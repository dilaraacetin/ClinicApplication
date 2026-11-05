/**
 * Three states every list needs: loading skeleton, empty state and error state
 * (docs/02-MOBILE.md § 4).
 */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from './button';
import { Icon, type IconName } from './icon';
import { colors, radius, spacing, typography } from '@/lib/theme';

type SkeletonListProps = {
  rows?: number;
  rowHeight?: number;
  style?: StyleProp<ViewStyle>;
};

export function SkeletonList({ rows = 4, rowHeight = 64, style }: SkeletonListProps) {
  // The Animated.Value must stay stable for the component's lifetime, not be recreated per render.
  const [pulse] = useState(() => new Animated.Value(0.4));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.4, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View accessibilityLabel="Yükleniyor" style={[styles.stack, style]}>
      {Array.from({ length: rows }, (_, i) => (
        <Animated.View key={i} style={[styles.skeleton, { height: rowHeight, opacity: pulse }]} />
      ))}
    </View>
  );
}

type EmptyStateProps = {
  /** A large muted glyph above the title; the notification list uses a bell. */
  icon?: IconName;
  title: string;
  /** Short description telling the user what to do next. */
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function EmptyState({ icon, title, description, actionLabel, onAction }: EmptyStateProps) {
  return (
    <View style={styles.centered}>
      {icon ? (
        <View style={styles.emptyIcon}>
          <Icon name={icon} size={36} color={colors.textMuted} />
        </View>
      ) : null}
      <Text style={styles.title}>{title}</Text>
      {description ? <Text style={styles.description}>{description}</Text> : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} variant="secondary" onPress={onAction} style={styles.action} />
      ) : null}
    </View>
  );
}

type ErrorStateProps = {
  /** Plain-language message; never leak technical detail or patient data. */
  message?: string;
  onRetry?: () => void;
};

export function ErrorState({
  message = 'Bir şeyler ters gitti. Bağlantınızı kontrol edip tekrar deneyin.',
  onRetry,
}: ErrorStateProps) {
  return (
    <View style={styles.centered}>
      <Text style={styles.title}>Yüklenemedi</Text>
      <Text style={styles.description}>{message}</Text>
      {onRetry ? (
        <Button label="Tekrar dene" variant="secondary" onPress={onRetry} style={styles.action} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
  },
  skeleton: {
    backgroundColor: colors.skeleton,
    borderRadius: radius.lg,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.xl,
    gap: spacing.sm,
  },
  emptyIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.neutralSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  title: {
    ...typography.h3,
    color: colors.text,
    textAlign: 'center',
  },
  description: {
    ...typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
  },
  action: {
    marginTop: spacing.md,
  },
});
