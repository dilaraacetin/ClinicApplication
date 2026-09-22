import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Card } from './card';
import { Icon, type IconName } from './icon';
import { colors, radius, spacing, typography } from '@/lib/theme';

type StatTone = 'surface' | 'primary' | 'warning' | 'danger';

type StatCardProps = {
  /** The large figure — "18", "+4 sa", "₺12.450" */
  value: string;
  /** Label under the figure — "Bugünkü seans" */
  label: string;
  /** Optional third line — "2 tamamlandı · 1 iptal" */
  hint?: string;
  /** Sits in a soft square above the figure, matching the card's tone. */
  icon?: IconName;
  tone?: StatTone;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
};

const valueColors: Record<StatTone, string> = {
  surface: colors.text,
  primary: colors.text,
  warning: colors.warningText,
  danger: colors.danger,
};

const iconColors: Record<StatTone, string> = {
  surface: colors.primary,
  primary: colors.primary,
  warning: colors.warningText,
  danger: colors.danger,
};

const iconBackgrounds: Record<StatTone, string> = {
  surface: colors.primarySoft,
  primary: colors.surface,
  warning: colors.warningSoft,
  danger: colors.dangerSoft,
};

export function StatCard({
  value,
  label,
  hint,
  icon,
  tone = 'surface',
  onPress,
  style,
}: StatCardProps) {
  return (
    <Card tone={tone} onPress={onPress} accessibilityLabel={`${value} ${label}`} style={style}>
      {icon ? (
        <View style={[styles.icon, { backgroundColor: iconBackgrounds[tone] }]}>
          <Icon name={icon} size={20} color={iconColors[tone]} />
        </View>
      ) : null}

      <Text style={[styles.value, { color: valueColors[tone] }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.label}>{label}</Text>
      {hint ? (
        <Text style={[styles.hint, tone === 'warning' && styles.hintWarning]} numberOfLines={1}>
          {hint}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  icon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  value: { ...typography.stat },
  label: { ...typography.caption, color: colors.textMuted, marginTop: spacing.xs },
  hint: { ...typography.caption, color: colors.primary, marginTop: spacing.sm },
  hintWarning: { color: colors.warningText },
});
