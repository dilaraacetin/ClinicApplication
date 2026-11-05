import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from './button';
import { Icon, type IconName } from './icon';
import { colors, radius, shadow, spacing, typography } from '@/lib/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  icon?: IconName;
  title: string;
  description?: string;
  /** Extra content between the description and the buttons — a warning box. */
  children?: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  loading?: boolean;
  /** `danger` paints the confirm button red; irreversible actions use it. */
  tone?: 'primary' | 'danger';
  cancelLabel?: string;
  /**
   * Centres the icon and the text, and stacks the buttons with the affirmative
   * one on top. For an invitation — "shall we turn these on?" — rather than a
   * decision with a consequence, where the two answers face each other.
   */
  layout?: 'default' | 'centered';
};

/**
 * A centred confirmation dialog.
 *
 * The bottom sheet is for choosing among several things; a decision with two
 * answers and a consequence reads better in the middle of the screen, where it
 * interrupts rather than slides in beside the thing it is about.
 */
export function ConfirmDialog({
  visible,
  onClose,
  icon,
  title,
  description,
  children,
  confirmLabel,
  onConfirm,
  loading = false,
  tone = 'primary',
  cancelLabel = 'Vazgeç',
  layout = 'default',
}: Props) {
  if (!visible) return null;

  const centred = layout === 'centered';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        {/* Tapping outside cancels, which is what the ✕ would do. */}
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Kapat" onPress={onClose} />

        <View style={[styles.dialog, shadow.card, centred && styles.dialogCentred]}>
          {icon ? (
            <View
              style={[
                styles.iconTile,
                tone === 'danger' && styles.iconTileDanger,
                centred && styles.iconCircle,
              ]}
            >
              <Icon
                name={icon}
                size={centred ? 26 : 22}
                color={tone === 'danger' ? colors.danger : colors.primary}
              />
            </View>
          ) : null}

          <Text style={[styles.title, centred && styles.centredText]}>{title}</Text>
          {description ? (
            <Text style={[styles.description, centred && styles.centredText]}>{description}</Text>
          ) : null}
          {children}

          {centred ? (
            <View style={styles.stackedActions}>
              <Button
                label={confirmLabel}
                variant={tone === 'danger' ? 'dangerSolid' : 'primary'}
                onPress={onConfirm}
                loading={loading}
                fullWidth
              />
              <Button label={cancelLabel} variant="ghostMuted" onPress={onClose} fullWidth />
            </View>
          ) : (
            <View style={styles.actions}>
              <Button
                label={cancelLabel}
                variant="secondary"
                onPress={onClose}
                style={styles.action}
              />
              <Button
                label={confirmLabel}
                variant={tone === 'danger' ? 'dangerSolid' : 'primary'}
                onPress={onConfirm}
                loading={loading}
                style={styles.action}
              />
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconTileDanger: { backgroundColor: colors.dangerSoft },
  iconCircle: { width: 72, height: 72, borderRadius: 36, alignSelf: 'center' },
  dialogCentred: { alignItems: 'stretch' },
  centredText: { textAlign: 'center' },
  stackedActions: { gap: spacing.xs },
  title: { ...typography.h3, color: colors.text },
  description: { ...typography.body, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flex: 1 },
});
