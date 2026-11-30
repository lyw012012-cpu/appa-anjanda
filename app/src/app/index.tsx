import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, AppState, Image, Linking, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { AppButton, Card, CatBadge, SectionTitle } from '@/components/ui';
import {
  IS_WEB,
  getPermissions,
  missingPermission,
  nextOccurrence,
  openNotificationSettings,
  requestPermissions,
  toIsoLocal,
  type Permissions,
} from '@/lib/alarm';
import { useAlarmStore } from '@/stores/alarm-store';
import { clearEvents, syncPending, useEventStore } from '@/stores/event-store';
import { armAlarm, deleteAlarm, getLibrary, usePendingStore } from '@/stores/orchestrator';
import { cats, color, font, radius, space } from '@/theme';
import type { Alarm } from '@/types/contracts';

// 첫 화면(I-8): 다음 알람, 알람 목록(다음 소리 3개와 이유), 알람 추가, 기록 수, 시연 도구.
const TIME_RULE = /^([01]\d|2[0-3]):[0-5]\d$/;
const newAlarmId = () => `a_${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}`; // 1절 알람 ID
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
// 실제 알람이 울리는 안드로이드 빌드(main 1f37dee 기준 preview d25b76d2) APK 파일. 빌드 페이지는 로그인해야 보여서 파일 주소를 쓴다
const APK_PAGE = 'https://expo.dev/artifacts/eas/_AO6JZ5f6fgY4MyluMuxDVtIyUJQHqS_04j4ZzKlamc.apk';

/** 켜진 알람 중 가장 먼저 울릴 것과 남은 시간. ponytail: 화면이 다시 그려질 때만 갱신(1분 타이머 없음) */
function nextRing(alarms: Alarm[]): { time: string; left: string } | null {
  const now = Date.now();
  const soonest = alarms
    .filter((a) => a.enabled)
    .map((a) => ({ time: a.time, ms: Date.parse(nextOccurrence(a.time, toIsoLocal(now))) - now }))
    .sort((x, y) => x.ms - y.ms)[0];
  if (!soonest) return null;
  const min = Math.ceil(soonest.ms / 60_000);
  const h = Math.floor(min / 60);
  return { time: soonest.time, left: h > 0 ? `${h}시간 ${min % 60}분 뒤` : `${min}분 뒤` };
}

export default function HomeScreen() {
  const [perm, setPerm] = useState<Permissions | null>(null);
  const [time, setTime] = useState('07:00');
  const [log, setLog] = useState('');
  const [showTools, setShowTools] = useState(false);
  const alarms = useAlarmStore((s) => s.alarms);
  const plans = usePendingStore((s) => s.plans);
  const error = usePendingStore((s) => s.error);
  const events = useEventStore((s) => s.events);

  // 첫 실행 때 빠진 권한을 바로 요청하고, 설정 화면에서 돌아올 때마다 다시 읽는다.
  // ponytail: 매 실행마다 요청함(거부하면 매번 뜸). 안내 화면에서 한 번만 묻는 건 다음 단계
  useEffect(() => {
    getPermissions()
      .then(async (p) => setPerm(missingPermission(p) ? await requestPermissions() : p))
      .catch((e) => setLog(`권한 확인 실패: ${e}`));
    const sub = AppState.addEventListener('change', (s) => s === 'active' && getPermissions().then(setPerm));
    return () => sub.remove();
  }, []);

  const add = async (t: string) => {
    if (!TIME_RULE.test(t)) return setLog('시각은 HH:mm (예: 07:00)');
    const alarm: Alarm = { id: newAlarmId(), time: t, enabled: true };
    useAlarmStore.getState().addAlarm(alarm);
    await armAlarm(alarm);
    setLog(`${t} 알람 추가`);
  };

  const toggle = async (a: Alarm) => {
    useAlarmStore.getState().toggleAlarm(a.id);
    await armAlarm({ ...a, enabled: !a.enabled });
  };

  const remove = async (a: Alarm) => {
    try {
      await deleteAlarm(a); // 예약을 먼저 지우고 목록에서 뺀다
      setLog(`${a.time} 알람 삭제`);
    } catch (e) {
      setLog(`삭제 실패(예약이 남아 있어요, 다시 눌러 주세요): ${e}`);
    }
  };

  // 삭제 전 확인. 웹의 Alert는 버튼을 못 띄워서 브라우저 confirm을 쓴다
  const confirmRemove = (a: Alarm) => {
    const message = `${a.time} 알람을 삭제할까요?`;
    if (IS_WEB) {
      if ((globalThis as { confirm?: (m: string) => boolean }).confirm?.(message) ?? true) void remove(a);
      return;
    }
    Alert.alert('알람 삭제', message, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => void remove(a) },
    ]);
  };

  const titleOf = (id: string) => getLibrary().sounds.find((s) => s.id === id)?.title ?? id;
  const next = nextRing(alarms);
  const permMissing = !IS_WEB && perm !== null && missingPermission(perm);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Card tone="cream" style={styles.hero}>
        <View style={styles.heroText}>
          <Text style={styles.heroLabel}>{next ? '다음 알람' : '아빠 안잔다'}</Text>
          <Text style={styles.heroTime}>{next ? next.time : '알람 없음'}</Text>
          <Text style={styles.heroSub}>{next ? next.left : '알람을 추가해 보세요'}</Text>
        </View>
        <CatBadge source={cats.sit} size={112} label="노란 고양이" />
      </Card>

      {error && <Text style={styles.error}>{error}</Text>}
      {permMissing && (
        <Card tone="cheek">
          <Text style={styles.body}>알람 권한이 꺼져 있어요. 켜야 잠금 화면 위로 정시에 울려요.</Text>
          <View style={styles.row}>
            <AppButton title="권한 켜기" variant="primary" onPress={async () => setPerm(await requestPermissions())} />
            <AppButton title="알림 설정" onPress={openNotificationSettings} />
          </View>
        </Card>
      )}
      {IS_WEB && (
        <Card>
          <Text style={styles.small}>
            웹 체험판입니다. 브라우저는 알람을 예약할 수 없어서, 알람을 추가한 뒤 &quot;지금 울려 보기&quot;로 3단계 울림·상태
            질문·스누즈·재확인을 체험합니다(체험에서는 스누즈·재확인을 기다리지 않고 바로 울림). 정해진 시각에 울리는 알람은
            안드로이드 앱에서 동작합니다.
          </Text>
          <AppButton title="안드로이드 앱 설치(APK)" onPress={() => Linking.openURL(APK_PAGE)} />
        </Card>
      )}

      <View style={styles.row}>
        <AppButton title="처음 설정" onPress={() => router.push('/setup')} />
        <AppButton title="소리 목록" onPress={() => router.push('/sounds')} />
        <AppButton title="통계" onPress={() => router.push('/stats')} />
      </View>

      <SectionTitle>알람</SectionTitle>
      {alarms.length === 0 && (
        <Card style={styles.empty}>
          <Image source={cats.white} style={styles.emptyCat} resizeMode="contain" accessibilityLabel="하얀 고양이" />
          <Text style={styles.sub}>아직 알람이 없어요</Text>
        </Card>
      )}
      {alarms.map((a) => {
        const plan = plans[a.id];
        return (
          <Card key={a.id} style={!a.enabled && styles.off}>
            <View style={styles.between}>
              <Text style={styles.time}>{a.time}</Text>
              <Switch
                value={a.enabled}
                onValueChange={() => toggle(a)}
                trackColor={{ false: color.border, true: color.yellow }}
                thumbColor={a.enabled ? color.text : color.card}
                {...{ activeThumbColor: color.text }} // 웹(react-native-web)은 켜진 손잡이 색을 이 이름으로 받는다
                accessibilityLabel={`${a.time} 알람 ${a.enabled ? '끄기' : '켜기'}`}
              />
            </View>
            {plan && a.enabled && (
              <>
                {plan.stages.map((s) => (
                  <View key={s.stage} style={styles.stage}>
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{s.stage}</Text>
                    </View>
                    <Text style={styles.body}>{titleOf(s.soundId)}</Text>
                  </View>
                ))}
                <View style={styles.reason}>
                  <Text style={styles.small}>왜 이 소리? {plan.reason}</Text>
                </View>
              </>
            )}
            <View style={styles.row}>
              {plan && a.enabled && (
                <AppButton
                  title="지금 울려 보기"
                  variant="primary"
                  style={styles.grow}
                  onPress={() => router.push({ pathname: '/alarm/[alarmId]', params: { alarmId: a.id, demo: '1' } })}
                />
              )}
              <AppButton title="삭제" variant="link" onPress={() => confirmRemove(a)} />
            </View>
          </Card>
        );
      })}

      <Card>
        <Text style={styles.body}>새 알람 (시각 HH:mm)</Text>
        <View style={styles.row}>
          <TextInput
            style={styles.input}
            value={time}
            onChangeText={setTime}
            placeholder="07:00"
            placeholderTextColor={color.sub}
            accessibilityLabel="알람 시각"
          />
          <AppButton title="+ 추가" variant="primary" style={styles.grow} onPress={() => add(time)} />
        </View>
        {!IS_WEB && <AppButton title="2분 뒤 시연 알람" onPress={() => add(hhmm(new Date(Date.now() + 2 * 60_000)))} />}
      </Card>

      <View style={styles.between}>
        <Text style={styles.sub}>기록 {events.length}개 (기기 저장)</Text>
        <AppButton title={showTools ? '시연 도구 닫기' : '시연 도구'} variant="link" onPress={() => setShowTools(!showTools)} />
      </View>
      {showTools && (
        <Card>
          {events.slice(-3).map((e) => (
            <Text key={e.eventId} style={styles.small}>
              {e.occurrenceAt.slice(5, 16)} · {e.played.map((p) => `${p.stage}:${p.end}`).join(' ')} · 답 {e.state ?? '-'} · 재확인{' '}
              {e.recheck}
            </Text>
          ))}
          {!IS_WEB && perm && (
            <Text style={styles.small}>
              권한: 정확한 알람 {String(perm.canScheduleExactAlarms)} · 전체 화면 {String(perm.canUseFullScreenIntent)} · 알림{' '}
              {String(perm.canPostNotifications)}
            </Text>
          )}
          <View style={styles.row}>
            <AppButton title="기록 올리기" onPress={async () => setLog(`업로드 ${JSON.stringify(await syncPending())}`)} />
            <AppButton title="기록 지우기(시연용)" onPress={clearEvents} />
          </View>
        </Card>
      )}
      {log ? <Text style={styles.small}>{log}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.bg },
  container: { padding: space.l, gap: space.m, paddingBottom: space.xl * 2 },
  hero: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.xl },
  heroText: { flex: 1, gap: 2 },
  heroLabel: { fontSize: font.small, color: color.sub, fontWeight: '600' },
  heroTime: { fontSize: font.huge - 16, fontWeight: '700', color: color.text },
  heroSub: { fontSize: font.body, color: color.sub },
  row: { flexDirection: 'row', gap: space.s, flexWrap: 'wrap', alignItems: 'center' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  grow: { flexGrow: 1 },
  off: { opacity: 0.6 },
  time: { fontSize: 40, fontWeight: '700', color: color.text },
  stage: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  badge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: color.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: font.small, fontWeight: '700', color: color.text },
  reason: { backgroundColor: color.bg, borderRadius: radius.s, padding: space.s },
  empty: { alignItems: 'center' },
  emptyCat: { width: 110, height: 118 },
  input: {
    borderWidth: 1.5,
    borderColor: color.border,
    borderRadius: radius.s,
    paddingHorizontal: space.m,
    minHeight: 48,
    minWidth: 96,
    fontSize: font.title,
    color: color.text,
    backgroundColor: color.card,
  },
  body: { fontSize: font.body, color: color.text },
  sub: { fontSize: font.body, color: color.sub },
  small: { fontSize: font.small, color: color.sub },
  error: { color: color.danger },
});
