import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { colors, minTouchTarget, spacing, typography } from '@/lib/theme';

type ScreenHeaderProps = {
  title: string;
  subtitle?: string;
  /** Rendered on the right — a badge, a filter button, an action link. */
  right?: React.ReactNode;
  showBack?: boolean;
};

export function ScreenHeader({ title, subtitle, right, showBack = true }: ScreenHeaderProps) {
  const router = useRouter();

  return (
    <View style={styles.row}>
      {showBack && router.canGoBack() ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Geri"
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.back}
        >
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
      ) : null}

      <View style={styles.titles}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  back: {
    width: minTouchTarget,
    height: minTouchTarget,
    marginLeft: -spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backIcon: {
    fontSize: 30,
    lineHeight: 34,
    color: colors.text,
  },
  titles: { flex: 1, gap: 2 },
  title: { ...typography.h1, color: colors.text },
  subtitle: { ...typography.caption, color: colors.textMuted },
});
