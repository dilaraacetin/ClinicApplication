import { type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius, shadow, spacing } from '@/lib/theme';

type CardTone = 'surface' | 'primary' | 'warning' | 'danger';

type CardProps = {
  children: ReactNode;
  tone?: CardTone;
  /** Dashed border — for "empty slot" and "+ add new" cards. */
  dashed?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

const toneStyles: Record<CardTone, ViewStyle> = {
  surface: { backgroundColor: colors.surface },
  primary: { backgroundColor: colors.primarySoft },
  warning: { backgroundColor: colors.warningSoft },
  danger: { backgroundColor: colors.dangerSoft },
};

/** 16px radius, very light shadow, generous padding (docs/00-PROJE-GENEL.md § 4). */
export function Card({
  children,
  tone = 'surface',
  dashed = false,
  onPress,
  accessibilityLabel,
  style,
}: CardProps) {
  const composed: StyleProp<ViewStyle> = [
    styles.base,
    toneStyles[tone],
    tone === 'surface' && !dashed && shadow.card,
    dashed && styles.dashed,
    style,
  ];

  if (!onPress) {
    return <View style={composed}>{children}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [composed, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  dashed: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: 'transparent',
  },
  pressed: {
    opacity: 0.85,
  },
});
