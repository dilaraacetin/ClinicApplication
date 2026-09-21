import { StyleSheet, Text, View } from 'react-native';
import { Badge } from './badge';
import { Card } from './card';
import { Screen } from './screen';
import { colors, spacing, tabBarHeight, typography } from '@/lib/theme';

type PlaceholderProps = {
  title: string;
  /** Which phase delivers this screen — docs/00-PROJE-GENEL.md § 8. */
  phase: string;
  /** One-sentence summary of what the screen will do. */
  summary: string;
};

/** Phase 0 stub screen. Exists so routing and navigation work; replaced when its phase lands. */
export function Placeholder({ title, phase, summary }: PlaceholderProps) {
  return (
    <Screen bottomInset={tabBarHeight}>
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
