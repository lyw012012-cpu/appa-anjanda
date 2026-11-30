import type { ReactNode } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { color, font, radius, space } from '@/theme';

// 화면 공통 부품. React Native 기본 Button은 모양을 바꿀 수 없어서 Pressable로 만든다.
type Variant = 'primary' | 'secondary' | 'link' | 'night' | 'nightOutline' | 'nightLink';

type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  title: string;
  sub?: string; // 버튼 아래 줄 설명(누르면 어떻게 되는지)
  variant?: Variant;
  large?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function AppButton({ title, sub, variant = 'secondary', large, style, ...rest }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        large && styles.large,
        box[variant],
        pressed && styles.pressed,
        rest.disabled && styles.disabled,
        style,
      ]}
      {...rest}
    >
      <Text style={[styles.label, large && styles.largeLabel, label[variant]]}>{title}</Text>
      {sub ? <Text style={[styles.sub, label[variant]]}>{sub}</Text> : null}
    </Pressable>
  );
}

export function Card({ children, tone = 'white', style }: { children: ReactNode; tone?: 'white' | 'cream' | 'cheek'; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, tone === 'cream' && styles.cream, tone === 'cheek' && styles.cheek, style]}>{children}</View>;
}

/** 흰 동그라미 안의 고양이. 그림이 흰 바탕이라(몸 안쪽도 흰색) 투명 처리 대신 원 안에 넣는다 */
export function CatBadge({ source, size = 120, label = '고양이' }: { source: ImageSourcePropType; size?: number; label?: string }) {
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size / 2 }]}>
      <Image source={source} style={{ width: size * 0.8, height: size * 0.7 }} resizeMode="contain" accessibilityLabel={label} />
    </View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={styles.section}>{children}</Text>;
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    borderRadius: radius.m,
    alignItems: 'center',
    justifyContent: 'center',
  },
  large: { minHeight: 72, borderRadius: radius.l },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  label: { fontSize: font.body, fontWeight: '600' },
  largeLabel: { fontSize: 22, fontWeight: '700' },
  sub: { fontSize: font.small, marginTop: 2 },
  card: {
    backgroundColor: color.card,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.l,
    gap: space.s,
  },
  cream: { backgroundColor: color.cream, borderColor: color.cream },
  cheek: { backgroundColor: color.cheek, borderColor: color.cheek },
  badge: { backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  section: { fontSize: font.title, fontWeight: '700', color: color.text, marginTop: space.s },
});

const box = StyleSheet.create({
  primary: { backgroundColor: color.yellow },
  secondary: { backgroundColor: color.card, borderWidth: 1.5, borderColor: color.text },
  link: { minHeight: 44, paddingHorizontal: space.s },
  night: { backgroundColor: color.cream },
  nightOutline: { borderWidth: 1.5, borderColor: color.nightSub },
  nightLink: { minHeight: 44 },
});

const label = StyleSheet.create({
  primary: { color: color.text },
  secondary: { color: color.text },
  link: { color: color.sub, textDecorationLine: 'underline' },
  night: { color: color.night },
  nightOutline: { color: color.nightText },
  nightLink: { color: color.nightSub, textDecorationLine: 'underline' },
});
