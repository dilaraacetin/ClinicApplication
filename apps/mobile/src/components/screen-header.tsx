import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Icon } from './icon';
import { colors, minTouchTarget, radius, spacing, typography } from '@/lib/theme';

type ScreenHeaderProps = {
  title: string;
  /** Small line above the title — a date, a week range, a subtitle. */
  subtitle?: string;
  /** Rendered on the right — a badge, a filter button, an action link. */
  right?: React.ReactNode;
  showBack?: boolean;
  /** A modal closes rather than goes back, so its button is an ✕. */
  variant?: 'back' | 'close';
  /** Centres the title between the two round buttons, as the modals do. */
  centered?: boolean;
  /**
   * Puts the subtitle under the title rather than above it. Above is the house
   * default — a date or a week range leading into the screen name — but a
   * subtitle that describes the screen reads after it.
   */
  subtitleBelow?: boolean;
};

export function ScreenHeader({
  title,
  subtitle,
  right,
  showBack = true,
  variant = 'back',
  centered = false,
  subtitleBelow = false,
}: ScreenHeaderProps) {
  const router = useRouter();
  const canGoBack = showBack && router.canGoBack();

  return (
    <View style={styles.row}>
      {canGoBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={variant === 'close' ? 'Kapat' : 'Geri'}
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.circle}
        >
          <Icon name={variant === 'close' ? 'close' : 'chevron'} size={20} color={colors.text} />
        </Pressable>
      ) : null}

      <View style={[styles.titles, centered && styles.titlesCentered]}>
        {subtitle && !subtitleBelow ? (
          <Text style={[styles.subtitle, centered && styles.centeredText]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
        <Text style={[styles.title, centered && styles.centeredTitle]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle && subtitleBelow ? (
          <Text style={[styles.subtitle, centered && styles.centeredText]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {right ?? (centered && canGoBack ? <View style={styles.circleSpacer} /> : null)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  circle: {
    width: minTouchTarget,
    height: minTouchTarget,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    // The chevron icon points right; the back button needs it pointing left.
    transform: [{ scaleX: -1 }],
  },
  circleSpacer: { width: minTouchTarget, height: minTouchTarget },
  titles: { flex: 1, gap: 2 },
  titlesCentered: { alignItems: 'center' },
  subtitle: { ...typography.caption, color: colors.textMuted },
  centeredText: { textAlign: 'center' },
  title: { ...typography.h1, color: colors.text },
  centeredTitle: { ...typography.h3, textAlign: 'center' },
});
