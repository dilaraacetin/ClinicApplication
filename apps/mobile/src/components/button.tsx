import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Icon, type IconName } from './icon';
import { colors, minTouchTarget, radius, spacing, typography } from '@/lib/theme';

export type ButtonVariant =
  'primary' | 'secondary' | 'ghost' | 'ghostMuted' | 'danger' | 'dangerSolid';

type ButtonProps = {
  label: string;
  onPress: () => void;
  /** `primary` is coral — use exactly one per screen. */
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  /** Drawn beside the label in the label's own colour. */
  icon?: IconName;
  iconPosition?: 'leading' | 'trailing';
  style?: StyleProp<ViewStyle>;
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  fullWidth = false,
  icon,
  iconPosition = 'leading',
  style,
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        variantStyles[variant],
        fullWidth && styles.fullWidth,
        pressed && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={labelColors[variant]} />
      ) : (
        <>
          {icon && iconPosition === 'leading' ? (
            <Icon name={icon} size={18} color={labelColors[variant]} />
          ) : null}
          <Text style={[styles.label, { color: labelColors[variant] }]} numberOfLines={1}>
            {label}
          </Text>
          {icon && iconPosition === 'trailing' ? (
            <Icon name={icon} size={18} color={labelColors[variant]} />
          ) : null}
        </>
      )}
    </Pressable>
  );
}

const variantStyles: Record<ButtonVariant, ViewStyle> = {
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  ghost: { backgroundColor: 'transparent' },
  // A dismissal that should not compete with the action beside it.
  ghostMuted: { backgroundColor: 'transparent' },
  danger: { backgroundColor: colors.dangerSoft },
  // Filled red — for the one tap that cannot be undone from the same screen.
  dangerSolid: { backgroundColor: colors.danger },
};

const labelColors: Record<ButtonVariant, string> = {
  primary: colors.onAccent,
  secondary: colors.text,
  ghost: colors.primary,
  ghostMuted: colors.textMuted,
  danger: colors.danger,
  dangerSolid: colors.onAccent,
};

const styles = StyleSheet.create({
  base: {
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
  label: {
    ...typography.bodyStrong,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.5,
  },
});
