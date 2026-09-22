import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components';
import { TextField } from '@/components/text-field';
import { useAddAmendment, type SessionNote } from './api';
import { useSession } from '@/features/auth/session';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Props = {
  patientId: string;
  /** The final note being corrected; null closes the sheet. */
  target: SessionNote | null;
  onClose: () => void;
};

/**
 * A final session note is a health record: it is never edited or deleted, a
 * correction is appended instead (docs/00-PROJE-GENEL.md § 6). This is the only
 * way to change what a saved note says.
 */
export function AmendmentSheet({ patientId, target, onClose }: Props) {
  const { profile } = useSession();
  const addAmendment = useAddAmendment(patientId);
  const [content, setContent] = useState('');

  function close() {
    setContent('');
    addAmendment.reset();
    onClose();
  }

  if (!target) return null;

  const isValid = content.trim().length > 0;

  function submit() {
    if (!isValid || !profile || !target) return;
    addAmendment.mutate(
      {
        clinicId: profile.clinic_id,
        sessionNoteId: target.id,
        authorId: profile.id,
        content,
      },
      { onSuccess: close },
    );
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Kapat" />

      <View style={styles.sheet}>
        <Text style={styles.title}>Düzeltme ekle</Text>
        <Text style={styles.hint}>
          Kaydedilmiş not değiştirilmez. Yazdığınız düzeltme, notun altına adınız ve tarihle
          birlikte eklenir.
        </Text>

        <TextField
          label="Düzeltme"
          value={content}
          onChangeText={setContent}
          placeholder="Neyin düzeltildiğini ve gerekçesini yazın"
          multiline
          numberOfLines={4}
        />

        {addAmendment.isError ? (
          <Text style={styles.error}>Düzeltme kaydedilemedi. Tekrar deneyin.</Text>
        ) : null}

        <View style={styles.actions}>
          <Button label="Vazgeç" variant="secondary" onPress={close} />
          <Button
            label="Kaydet"
            onPress={submit}
            disabled={!isValid}
            loading={addAmendment.isPending}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#2B2B2855' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  title: { ...typography.h2, color: colors.text },
  hint: { ...typography.caption, color: colors.textMuted },
  error: { ...typography.caption, color: colors.danger },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
});
