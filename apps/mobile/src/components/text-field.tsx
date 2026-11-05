import { forwardRef, type ComponentRef, type ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { Icon, type IconName } from './icon';
import { colors, minTouchTarget, radius, spacing, typography } from '@/lib/theme';

type TextFieldProps = TextInputProps & {
  label?: string;
  /** Grey helper text under the label — the SOAP form's prompts. */
  hint?: string;
  error?: string | null;
  containerStyle?: StyleProp<ViewStyle>;
  /** A muted glyph inside the field, at the start — the login screen's fields. */
  leadingIcon?: IconName;
  /** A control inside the field, at the end — the password reveal toggle. */
  trailing?: ReactNode;
};

// RN 0.88 separated TextInput's component type from its instance type;
// ComponentRef picks the instance, which is what a ref actually holds.
export const TextField = forwardRef<ComponentRef<typeof TextInput>, TextFieldProps>(
  function TextField(
    { label, hint, error, containerStyle, style, multiline, leadingIcon, trailing, ...rest },
    ref,
  ) {
    const decorated = Boolean(leadingIcon || trailing);

    const input = (
      <TextInput
        ref={ref}
        multiline={multiline}
        placeholderTextColor={colors.textMuted}
        style={[
          // With decorations the frame moves to the row, so the input itself
          // must not draw a second border inside it.
          decorated ? styles.bareInput : styles.input,
          multiline && styles.multiline,
          !decorated && Boolean(error) && styles.inputError,
          style,
        ]}
        {...rest}
      />
    );

    return (
      <View style={[styles.container, containerStyle]}>
        {label ? <Text style={styles.label}>{label}</Text> : null}
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
        {decorated ? (
          <View style={[styles.row, Boolean(error) && styles.inputError]}>
            {leadingIcon ? <Icon name={leadingIcon} size={18} color={colors.textMuted} /> : null}
            {input}
            {trailing}
          </View>
        ) : (
          input
        )}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  label: {
    ...typography.bodyStrong,
    color: colors.text,
  },
  hint: {
    ...typography.caption,
    color: colors.textMuted,
  },
  input: {
    minHeight: minTouchTarget,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    ...typography.body,
    color: colors.text,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  bareInput: {
    flex: 1,
    paddingVertical: spacing.sm,
    ...typography.body,
    color: colors.text,
  },
  multiline: {
    minHeight: 104,
    textAlignVertical: 'top',
    paddingTop: spacing.md,
  },
  inputError: {
    borderColor: colors.danger,
  },
  error: {
    ...typography.caption,
    color: colors.danger,
  },
});
