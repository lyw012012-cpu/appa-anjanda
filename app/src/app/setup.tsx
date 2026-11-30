import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppButton, Card, CatBadge } from '@/components/ui';
import { soundAssets } from '@/data/sound-assets';
import { useAlarmStore } from '@/stores/alarm-store';
import { armAlarm, getLibrary } from '@/stores/orchestrator';
import { getSettings, updateSettings } from '@/stores/settings-store';
import { cats, color, font, radius, space } from '@/theme';

// 처음 설정(I-8, C12): 계열 대표 소리를 들어 보고 고르기(서로 다른 계열 2개 이상 권장), 시작 음량.
const VOLUMES = [0.3, 0.5, 0.7];

export default function SetupScreen() {
  const reps = getLibrary().sounds.filter((s) => s.groupRep);
  const [chosen, setChosen] = useState<string[]>(getSettings().chosen);
  const [volume, setVolume] = useState(getSettings().startVolume);
  const player = useRef<AudioPlayer | null>(null);
  useEffect(() => () => player.current?.remove(), []);

  const listen = (id: string, v: number) => {
    player.current ??= createAudioPlayer(null);
    const p = player.current;
    p.replace(soundAssets[id]);
    p.volume = v;
    p.play();
  };

  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const groups = new Set(reps.filter((s) => chosen.includes(s.id)).map((s) => s.group));

  const save = async () => {
    player.current?.pause();
    updateSettings({ chosen, startVolume: volume });
    for (const a of useAlarmStore.getState().alarms) await armAlarm(a); // 설정이 바뀌면 다시 계획(C10)
    router.back();
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.head}>
        <View style={styles.grow}>
          <Text style={styles.title}>어떤 소리가 편한가요?</Text>
          <Text style={styles.small}>들어 보고 마음에 드는 소리를 고르세요. 서로 다른 종류를 2개 이상 고르면 좋아요.</Text>
        </View>
        <CatBadge source={cats.walk} size={88} label="노란 고양이" />
      </View>
      {reps.map((s) => {
        const on = chosen.includes(s.id);
        return (
          <View key={s.id} style={[styles.item, on && styles.itemOn]}>
            <AppButton title="▶ 듣기" onPress={() => listen(s.id, volume)} accessibilityLabel={`${s.title} 듣기`} />
            <Pressable
              style={styles.pick}
              onPress={() => toggle(s.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
            >
              <View style={styles.grow}>
                <Text style={styles.name}>{s.title}</Text>
                <Text style={styles.small}>{s.group}</Text>
              </View>
              <View style={[styles.check, on && styles.checkOn]}>{on && <Text style={styles.checkMark}>✓</Text>}</View>
            </Pressable>
          </View>
        );
      })}
      {chosen.length > 0 && groups.size < 2 && (
        <Card tone="cheek">
          <Text style={styles.body}>다른 종류도 하나 더 고르면 좋아요</Text>
        </Card>
      )}

      <Text style={styles.title}>이 크기면 깰 것 같나요?</Text>
      <View style={styles.row}>
        {VOLUMES.map((v) => (
          <AppButton
            key={v}
            title={`${Math.round(v * 100)}%`}
            variant={volume === v ? 'primary' : 'secondary'}
            accessibilityState={{ selected: volume === v }}
            style={styles.grow}
            onPress={() => {
              setVolume(v);
              const id = chosen[0] ?? reps[0]?.id;
              if (id) listen(id, v);
            }}
          />
        ))}
      </View>
      <AppButton title="저장하고 시작하기" variant="primary" large onPress={save} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: space.l, gap: space.m, paddingBottom: space.xl * 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  title: { fontSize: font.title, fontWeight: '700', color: color.text, marginTop: space.s },
  row: { flexDirection: 'row', gap: space.s, alignItems: 'center' },
  grow: { flex: 1 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    padding: space.m,
    borderRadius: radius.m,
    borderWidth: 1.5,
    borderColor: color.border,
    backgroundColor: color.card,
  },
  itemOn: { borderColor: color.text, backgroundColor: color.cream },
  pick: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: space.s },
  name: { fontSize: font.body, fontWeight: '600', color: color.text },
  check: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: color.sub,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: color.text, borderColor: color.text },
  checkMark: { color: color.card, fontWeight: '700' },
  body: { fontSize: font.body, color: color.text },
  small: { fontSize: font.small, color: color.sub },
});
