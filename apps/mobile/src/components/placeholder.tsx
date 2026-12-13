import { StyleSheet, Text, View } from 'react-native';
import { Badge } from './badge';
import { Card } from './card';
import { Screen } from './screen';
import { colors, spacing, typography } from '@/lib/theme';

type PlaceholderProps = {
  title: string;
  /** Shown as a badge, e.g. the phase that delivers the screen. */
  phase: string;
  /** One-sentence summary of what the screen will do. */
  summary: string;
};

/** Stub screen for routes that are not built yet. */
export function Placeholder({ title, phase, summary }: PlaceholderProps) {
  return (
    <Screen safeAreaBottom={false}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <Badge label={phase} variant="neutral" />
      </View>
      <Card>
        <Text style={styles.summary}>{summary}</Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  title: {
    ...typography.h1,
    color: colors.text,
    flexShrink: 1,
  },
  summary: {
    ...typography.body,
    color: colors.textMuted,
  },
});
