import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { loadSoundLibrary } from '@/lib/sound-library';
import { color, font, space } from '@/theme';

// I-5 확인용 화면: 앱 시작 때 읽어 검사한 소리 목록(제목·계열·520 닮음·음높이·거슬림).
export default function SoundsScreen() {
  const result = useMemo(() => {
    try {
      return { lib: loadSoundLibrary(), error: null };
    } catch (e) {
      return { lib: null, error: String(e) };
    }
  }, []);

  if (!result.lib) return <Text style={styles.error}>소리 목록 오류: {result.error}</Text>;
  const { sounds, model } = result.lib;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>
        소리 {sounds.length}개 · 영점 {model.simMedian}
      </Text>
      <View style={[styles.row, styles.head]}>
        <Text style={[styles.cell, styles.name]}>제목</Text>
        <Text style={styles.cell}>계열</Text>
        <Text style={styles.cell}>520 닮음</Text>
        <Text style={styles.cell}>음높이</Text>
        <Text style={styles.cell}>거슬림</Text>
      </View>
      {sounds.map((s) => (
        <View key={s.id} style={styles.row}>
          <Text style={[styles.cell, styles.name]}>{s.title}</Text>
          <Text style={styles.cell}>{s.group}</Text>
          <Text style={styles.cell}>{s.sim520.hand.toFixed(2)}</Text>
          <Text style={styles.cell}>{s.pitch.toFixed(2)}</Text>
          <Text style={styles.cell}>{s.harshness.toFixed(2)}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: space.l, gap: 6 },
  title: { fontSize: font.title, fontWeight: '700', color: color.text, marginBottom: space.s },
  row: { flexDirection: 'row', gap: space.s, paddingVertical: 6, borderBottomWidth: 1, borderColor: color.border },
  head: { borderBottomWidth: 1.5, borderColor: color.text, backgroundColor: color.cream },
  cell: { width: 56, fontSize: 12, color: color.text },
  name: { flex: 1, width: undefined },
  error: { padding: space.l, color: color.danger },
});
