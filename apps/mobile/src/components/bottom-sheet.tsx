import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Icon } from './icon';
import { colors, radius, spacing, typography } from '@/lib/theme';

type BottomSheetProps = {
  visible: boolean;
  onClose: () => void;
  title: string;
  /** Small line under the title — usually who or what the sheet is about. */
  subtitle?: string;
  children: ReactNode;
  /** Pinned under the scrollable body, so the primary action never scrolls away. */
  footer?: ReactNode;
};

/**
 * The shared bottom sheet.
 *
 * Every sheet in the app used to carry its own copy of this modal, and none of
 * them moved when the keyboard opened — on a phone the keyboard covered most
 * of the form and there was no way to scroll to the rest. Here the sheet sits
 * inside a KeyboardAvoidingView so it rides above the keyboard, and its body
 * scrolls so a long form is always reachable.
 */
export function BottomSheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: BottomSheetProps) {
  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* The backdrop takes the space above the sheet, which is what pushes
            the sheet to the bottom — and lets the keyboard shrink it. */}
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Kapat" />

        <View style={styles.sheet}>
          <View style={styles.grabber} />

          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title}>{title}</Text>
              {subtitle ? (
                <Text style={styles.subtitle} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kapat"
              onPress={onClose}
              hitSlop={8}
              style={styles.close}
            >
              <Icon name="close" size={18} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.body}
          >
            {children}
          </ScrollView>

          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(43,43,40,0.35)' },
  sheet: {
    // Capped so the backdrop stays tappable even with a long form open.
    maxHeight: '88%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  headerText: { flex: 1, gap: 2 },
  title: { ...typography.h2, color: colors.text },
  subtitle: { ...typography.caption, color: colors.textMuted },
  close: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { gap: spacing.lg, paddingBottom: spacing.md },
  footer: { paddingTop: spacing.sm },
});
