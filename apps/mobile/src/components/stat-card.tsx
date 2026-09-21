import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Card } from './card';
import { colors, spacing, typography } from '@/lib/theme';

type StatCardProps = {
  /** The large figure — "18", "+4 sa", "₺12.450" */
  value: string;
  /** Caption below the figure — "Bugünkü seans" */
  label: string;
  /** Optional third line — "2 tamamlandı · 1 iptal" */
  hint?: string;
  tone?: 'surface' | 'primary' | 'warning' | 'danger';
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function StatCard({ value, label, hint, tone = 'surface', onPress, style }: StatCardProps) {
  const valueColor =
    tone === 'warning' ? colors.warningText : tone === 'danger' ? colors.danger : colors.text;

  return (
    <Card tone={tone} onPress={onPress} accessibilityLabel={`${value} ${label}`} style={style}>
      <Text style={[styles.value, { color: valueColor }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.label}>{label}</Text>
      {hint ? (
        <View style={styles.hintRow}>
          <Text style={styles.hint} numberOfLines={1}>
            {hint}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  value: {
    ...typography.stat,
  },
  label: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  hintRow: {
    marginTop: spacing.sm,
  },
  hint: {
    ...typography.caption,
    color: colors.textMuted,
  },
});
