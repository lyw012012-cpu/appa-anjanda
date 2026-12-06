import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton, CatBadge } from '@/components/ui';
import { alarmConfig } from '@/config';
import { soundAssets } from '@/data/sound-assets';
import {
  IS_WEB,
  finishAlarm,
  holdNativeRing,
  raiseMediaVolume,
  releaseNativeRing,
  restoreMediaVolume,
  ringingInfo,
  setDemoRing,
  toIsoLocal,
} from '@/lib/alarm';
import { playSequence, type SequenceHandle, type Step } from '@/lib/sequence-player';
import {
  dropExcludedFromPlan,
  eventIdOf,
  getLibrary,
  handleOutcome,
  handleRecheck,
  planForRinging,
  recordState,
  snooze,
  storesHydrated,
  takeSnooze,
  usePendingStore,
} from '@/stores/orchestrator';
import { getEvents } from '@/stores/event-store';
import { getSettings, updateSettings } from '@/stores/settings-store';
import { cats, color, font, space } from '@/theme';
import type { PlayedStage, Stage, StateAnswer } from '@/types/contracts';

// 알람 울림 화면(C5 재생 순서, C6 판정, C12). 라우트 값은 라이브러리 알람 ID.
// 본 알람: 계획의 1→2→3단계를 stageSec씩 앱이 재생하고, 그동안 기본 알람음은 hold로 끈다. 다 지나면 hold를 풀어 안전장치.
// 안전장치가 maxSec 동안 울려도 못 끄면 gave_up(상태 질문 없음).
// 스누즈: snoozeMin 뒤 2단계부터 다시, snoozeCount가 maxSnooze를 넘으면 3단계부터. 같은 occurrence로 이어서 기록한다.
// 재확인(followUp): 1단계 소리를 작게 틀고 "일어났어요"를 기다린다. ASK_SEC 안에 안 누르면 응답 없음 → 기본 알람음.
const HOLD_SEC = 30;
const HOLD_RENEW_MS = 20_000;
const VOLUME_PIN_MS = 1_000; // 울리는 동안 볼륨 버튼으로 줄여도 이 안에 최대로 되돌린다(C5)
const ASK_SEC = 60; // 상태 질문·재확인을 기다리는 시간 [가설](C10)

type Phase = 'loading' | 'ringing' | 'asking' | 'recheck' | 'recheck_missed' | 'done';
type PlannedStep = Step & { soundId: string; title: string };

export default function AlarmScreen() {
  const {
    alarmId: nativeId,
    demo: demoParam,
    kind: demoKind,
  } = useLocalSearchParams<{ alarmId: string; demo?: string; kind?: 'snooze' | 'recheck' }>();
  // 지금 울려 보기(첫 화면): 예약된 알람 없이 이 화면을 바로 연다. 라우트 값은 우리 알람 ID. 웹·앱 같은 동작.
  // 기본 알람음(hold)은 건드리지 않고, 스누즈·재확인은 기다리지 않고 바로 이어서 울린다(kind)
  const demo = demoParam === '1' || IS_WEB;
  const hold = () => (demo ? Promise.resolve(false) : holdNativeRing(nativeId, HOLD_SEC));
  const release = () => (demo ? Promise.resolve() : releaseNativeRing(nativeId));
  const [phase, setPhase] = useState<Phase>('loading');
  const [step, setStep] = useState(0); // 단계 순번(0부터), 3이면 안전장치
  const [info, setInfo] = useState('');
  const [view, setView] = useState<PlannedStep[]>([]); // 화면에 보일 단계(steps ref와 같은 값)
  const seq = useRef<SequenceHandle | null>(null);
  const steps = useRef<PlannedStep[]>([]);
  const base = useRef(0); // 이번 울림이 시작한 단계 순번(스누즈 뒤 1 또는 2)
  const ring = useRef<{ alarmId: string; occurrenceAt: string } | null>(null);
  const recheckEventId = useRef<string | null>(null);
  const stepStartedAt = useRef(0);
  const played = useRef<PlayedStage[]>([]); // 끝난 구간(C6). 스누즈 전 구간 포함
  const snoozeCount = useRef(0);
  const finished = useRef(false);
  const phaseRef = useRef<Phase>('loading'); // 비동기 catch에서 읽는 울림 종류
  const giveUpTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pin = useRef<ReturnType<typeof setInterval> | undefined>(undefined); // 미디어 볼륨 고정
  // 앱 소리를 멈출 때마다: 볼륨 고정을 풀고 원래 볼륨으로
  const unpinVolume = () => {
    clearInterval(pin.current);
    restoreMediaVolume();
  };

  const currentIndex = () => base.current + (seq.current?.currentStep() ?? 0);
  // 끝나면 첫 화면으로. 재확인·스누즈가 다시 울릴 때 이 화면이 남아 있으면 새로 열리지 않기 때문(_layout)
  const leave = () => router.replace('/');

  // 지금 구간을 end로 닫아 played에 넣는다. i가 3 이상이면 안전장치
  const closeStage = (i: number, end: PlayedStage['end']) => {
    const s = steps.current[i];
    played.current.push({
      stage: s ? ((i + 1) as Stage) : 'safety',
      soundId: s ? s.soundId : null,
      volume: s ? s.volume : 1,
      startedAt: toIsoLocal(stepStartedAt.current),
      playedSec: (Date.now() - stepStartedAt.current) / 1000,
      end,
      features: null, // orchestrator가 계획에서 복사
    });
  };

  const record = (dismissed: boolean) => {
    const { alarmId, occurrenceAt } = ring.current!;
    return handleOutcome({
      alarmId,
      occurrenceAt,
      endedAt: toIsoLocal(Date.now()),
      played: played.current,
      snoozeCount: snoozeCount.current,
      dismissed,
      backfilled: false,
    });
  };

  // 안전장치가 maxSec 동안 울렸는데 못 끔(C6 gave_up): 기록하고 알람을 끝낸다. 상태 질문은 하지 않는다
  const giveUp = async () => {
    if (finished.current) return;
    finished.current = true;
    closeStage(steps.current.length, 'gave_up');
    await record(false);
    await finishAlarm(null);
    leave();
  };

  useEffect(() => {
    let renew: ReturnType<typeof setInterval> | undefined;
    let cancelled = false; // await 사이에 화면이 닫히면 뒤에 만든 interval·재생·타이머가 남지 않게
    (async () => {
      await storesHydrated(); // 꺼진 앱이 알람으로 켜졌으면 계획·스누즈 상태를 다 읽은 뒤에
      setDemoRing(demo);
      // 같은 화면에서 체험 스누즈·재확인으로 다시 시작할 때를 위해 초기화
      finished.current = false;
      base.current = 0;
      played.current = [];
      snoozeCount.current = 0;
      const r = demo
        ? { alarmId: nativeId, occurrenceAt: toIsoLocal(Date.now()), kind: demoKind ?? ('primary' as const) }
        : await ringingInfo(nativeId);
      if (cancelled) return;
      const plan = planForRinging(r.alarmId);
      const titleOf = (id: string) => getLibrary().sounds.find((s) => s.id === id)?.title ?? id;
      const toStep = (soundId: string, volume: number, seconds: number): PlannedStep => ({
        soundId,
        title: titleOf(soundId),
        source: soundAssets[soundId],
        volume,
        seconds,
      });
      ring.current = r;
      if (r.kind === 'snooze') {
        const s = takeSnooze(r.alarmId);
        if (s) {
          ring.current = { alarmId: r.alarmId, occurrenceAt: s.occurrenceAt }; // 처음 예약 시각 유지(C4)
          played.current = s.played;
          snoozeCount.current = s.snoozeCount;
        }
        base.current = snoozeCount.current > alarmConfig.maxSnooze ? 2 : 1;
      }
      recheckEventId.current = r.kind === 'recheck' ? (usePendingStore.getState().recheckEvent[r.alarmId] ?? null) : null;
      // 재확인은 방금 끈 울림의 1단계 소리로(대기 계획은 이미 다음 울림 것이라 쓰지 않는다)
      const first =
        getEvents().find((e) => e.eventId === recheckEventId.current)?.plan?.stages[0] ?? plan.stages[0];
      steps.current =
        r.kind === 'recheck'
          ? [toStep(first.soundId, Math.min(0.3, first.volume), ASK_SEC)]
          : plan.stages.map((s) => toStep(s.soundId, s.volume, alarmConfig.stageSec));
      setView(steps.current);
      setStep(base.current);
      stepStartedAt.current = Date.now(); // 첫 단계 콜백 전에 끄기를 눌러도 1970년이 기록되지 않게
      phaseRef.current = r.kind === 'recheck' ? 'recheck' : 'ringing';
      setPhase(phaseRef.current);

      const volume = raiseMediaVolume(); // hold 전에: 미디어 볼륨 0이면 앱 소리가 무음(I-1 확인 4)
      const held = await hold();
      if (cancelled) return;
      setInfo(
        demo ? plan.reason : `${held ? '기본 알람음 hold 중' : '기본 알람음 hold 실패'} · 미디어 볼륨 ${volume}\n${plan.reason}`,
      );
      renew = setInterval(hold, HOLD_RENEW_MS);
      pin.current = setInterval(raiseMediaVolume, VOLUME_PIN_MS); // 잠결에 볼륨을 내렸으면 바로 다시 올린다
      const handle = await playSequence(steps.current.slice(base.current), (j) => {
        const i = base.current + j;
        if (j > 0 && r.kind !== 'recheck') closeStage(i - 1, 'next');
        stepStartedAt.current = Date.now();
        setStep(i);
        if (i >= steps.current.length) {
          clearInterval(renew);
          unpinVolume(); // 안전장치는 알람 볼륨으로 울린다
          release();
          if (r.kind === 'recheck') {
            // 재확인에 응답 없음 → 다시 잠듦으로 기록하고 기본 알람음으로 깨운다(C5)
            if (recheckEventId.current) handleRecheck(recheckEventId.current, 'no_response');
            setPhase('recheck_missed');
          } else {
            giveUpTimer.current = setTimeout(giveUp, alarmConfig.maxSec * 1000);
          }
          setInfo('앱 소리 끝 → 기본 알람음');
        }
      });
      if (cancelled) handle.stop();
      else seq.current = handle;
    })().catch((e) => {
      // 소리 로드 실패 등: 앱 소리를 포기하고 기본 알람음(안전장치)으로. 알람은 실패해도 울려야 한다
      clearInterval(renew);
      unpinVolume();
      release();
      if (cancelled) return;
      setInfo(`앱 소리 실패 → 기본 알람음: ${e}`);
      // 울림을 모르거나 재확인이면 끄기만(재확인은 gave_up 기록 대상이 아님)
      if (!ring.current || finished.current || phaseRef.current === 'recheck') return setPhase('recheck_missed');
      setStep(steps.current.length);
      stepStartedAt.current = Date.now();
      setPhase('ringing');
      giveUpTimer.current = setTimeout(giveUp, alarmConfig.maxSec * 1000);
    });
    return () => {
      cancelled = true;
      clearInterval(renew);
      clearTimeout(giveUpTimer.current);
      seq.current?.stop();
      unpinVolume();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeId, demoKind]);

  // 체험: 스누즈·재확인을 기다리지 않고 같은 화면에서 바로 이어 울린다
  const demoNext = (kind: 'snooze' | 'recheck') =>
    router.replace({ pathname: '/alarm/[alarmId]', params: { alarmId: nativeId, demo: '1', kind } });

  const stopRinging = () => {
    clearTimeout(giveUpTimer.current);
    seq.current?.stop();
    unpinVolume();
  };

  const dismiss = () => {
    closeStage(currentIndex(), 'dismissed');
    stopRinging();
    setPhase('asking');
  };

  const doSnooze = async () => {
    if (!ring.current) return;
    closeStage(currentIndex(), 'snoozed');
    stopRinging();
    snoozeCount.current += 1;
    finished.current = true;
    const { alarmId, occurrenceAt } = ring.current;
    await snooze(alarmId, { occurrenceAt, played: played.current, snoozeCount: snoozeCount.current });
    if (demo) return demoNext('snooze');
    leave(); // 같은 화면이 열려 있으면 다시 울릴 때 새로 열리지 않는다(_layout)
  };

  const excludeCurrent = () => {
    const s = steps.current[currentIndex()];
    if (!s) return;
    updateSettings({ excluded: [...new Set([...getSettings().excluded, s.soundId])] });
    if (ring.current) dropExcludedFromPlan(ring.current.alarmId, ring.current.occurrenceAt); // 스누즈로 다시 울릴 때 안 나오게
    setInfo(`다음부터 "${s.title}"은(는) 쓰지 않아요`);
  };

  const answer = async (state: StateAnswer) => {
    if (finished.current || !ring.current) return;
    finished.current = true;
    setPhase('done');
    const { alarmId, occurrenceAt } = ring.current;
    try {
      await record(true);
      await recordState(eventIdOf(alarmId, occurrenceAt), state);
      if (demo && state !== 'awake') return demoNext('recheck'); // 실제로는 3분(졸려요)·7분 뒤
      leave(); // 첫 화면 카드에 다음 계획(소리 3개·이유)이 보인다
    } catch (e) {
      setInfo(`끝내기 실패: ${e}`);
    }
  };

  // 상태 질문을 ASK_SEC 안에 안 누르면 무응답(null)으로 처리(C10). answer는 finished ref로 한 번만 돈다
  useEffect(() => {
    if (phase !== 'asking') return;
    const t = setTimeout(() => answer(null), ASK_SEC * 1000);
    return () => clearTimeout(t);
    // 질문이 뜬 순간부터 한 번만 잰다(다른 렌더로 다시 시작하지 않게). answer는 finished ref로 한 번만 돈다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const recheckResponded = async () => {
    stopRinging();
    if (recheckEventId.current) handleRecheck(recheckEventId.current, 'responded');
    await finishAlarm(null);
    leave();
  };

  const current = view[step];
  const now = new Date();
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`; // 단계가 바뀔 때 다시 그려짐
  const cat = <CatBadge source={cats.sit} size={148} label="노란 고양이" />;
  return (
    <View style={styles.container}>
      {phase === 'ringing' && (
        <>
          <View style={styles.top}>
            <Text style={styles.sub}>{current ? `${step + 1}단계 / ${view.length}` : '안전장치'}</Text>
            <View style={styles.bars} accessibilityElementsHidden>
              {view.map((s, i) => (
                <View key={s.soundId + i} style={[styles.bar, i <= step && styles.barOn]} />
              ))}
            </View>
          </View>
          <View style={styles.middle}>
            {cat}
            <Text style={styles.clock}>{clock}</Text>
            {current && <Text style={styles.title}>{current.title}</Text>}
            {current && step < view.length - 1 && (
              <Text style={styles.sub}>{alarmConfig.stageSec}초 뒤 다른 소리로 바뀌어요</Text>
            )}
          </View>
          <View style={styles.actions}>
            <AppButton title="끄기" variant="night" large onPress={dismiss} />
            <AppButton title={`스누즈 ${alarmConfig.snoozeMin}분`} variant="nightOutline" onPress={doSnooze} />
            {current && <AppButton title="다음부터 이 소리 빼기" variant="nightLink" onPress={excludeCurrent} />}
          </View>
        </>
      )}
      {phase === 'asking' && (
        <>
          <View style={styles.middle}>
            {cat}
            <Text style={styles.big}>지금 어떠세요?</Text>
            <Text style={styles.sub}>답에 따라 다시 확인하러 와요</Text>
          </View>
          <View style={styles.actions}>
            <AppButton
              title="아직 졸려요"
              sub={`${alarmConfig.recheckSleepyMin}분 뒤 다시 확인`}
              variant="nightOutline"
              onPress={() => answer('sleepy')}
            />
            <AppButton
              title="일어나는 중이에요"
              sub={`${alarmConfig.recheckWakingMin}분 뒤 다시 확인`}
              variant="nightOutline"
              onPress={() => answer('waking')}
            />
            <AppButton title="완전히 깼어요" sub="여기서 끝" variant="night" onPress={() => answer('awake')} />
            <Text style={styles.sub}>{ASK_SEC}초 안에 답이 없으면 {alarmConfig.recheckWakingMin}분 뒤 다시 확인해요</Text>
          </View>
        </>
      )}
      {phase === 'recheck' && (
        <>
          <View style={styles.middle}>
            {cat}
            <Text style={styles.big}>일어나셨나요?</Text>
          </View>
          <View style={styles.actions}>
            <AppButton title="일어났어요" variant="night" large onPress={recheckResponded} />
            <Text style={styles.sub}>답이 없으면 기본 알람음으로 깨워요</Text>
          </View>
        </>
      )}
      {phase === 'recheck_missed' && (
        <>
          <View style={styles.middle}>
            <Text style={styles.big}>기본 알람음으로 깨워요</Text>
          </View>
          <View style={styles.actions}>
            <AppButton title="끄기" variant="night" large onPress={() => finishAlarm(null).then(leave)} />
          </View>
        </>
      )}
      {(phase === 'done' || phase === 'loading') && (
        <View style={styles.middle}>
          {cat}
          <Text style={styles.sub}>{phase === 'done' ? '저장하는 중…' : '준비하는 중…'}</Text>
        </View>
      )}
      {info ? <Text style={styles.info}>{info}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: space.xl, gap: space.l, backgroundColor: color.night },
  top: { alignItems: 'center', gap: space.s, paddingTop: space.l },
  bars: { flexDirection: 'row', gap: 6, width: 150 },
  bar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: color.nightLine },
  barOn: { backgroundColor: color.cream },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.m },
  clock: { fontSize: font.huge, fontWeight: '700', color: color.nightText },
  title: { fontSize: font.title, color: color.nightText, textAlign: 'center' },
  big: { fontSize: font.big, fontWeight: '700', color: color.nightText, textAlign: 'center' },
  sub: { fontSize: font.small + 1, color: color.nightSub, textAlign: 'center' },
  actions: { gap: space.m, paddingBottom: space.l },
  info: { fontSize: 12, color: color.nightSub },
});
