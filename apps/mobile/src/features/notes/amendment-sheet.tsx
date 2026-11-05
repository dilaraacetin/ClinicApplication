import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Button } from '@/components';
import { TextField } from '@/components/text-field';
import { useAddAmendment, type SessionNote } from './api';
import { useSession } from '@/features/auth/session';
import { colors, spacing, typography } from '@/lib/theme';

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

  const isValid = content.trim().length > 0;

  function submit() {
    if (!isValid || !profile || !target) return;
    addAmendment.mutate(
      { clinicId: profile.clinic_id, sessionNoteId: target.id, authorId: profile.id, content },
      { onSuccess: close },
    );
  }

  return (
    <BottomSheet
      visible={target !== null}
      onClose={close}
      title="Düzeltme ekle"
      subtitle={target ? `Seans notu · ${target.authorName}` : undefined}
      footer={
        <View style={styles.actions}>
          <Button label="Vazgeç" variant="secondary" onPress={close} style={styles.action} />
          <Button
            label="Kaydet"
            onPress={submit}
            disabled={!isValid}
            loading={addAmendment.isPending}
            style={styles.action}
          />
        </View>
      }
    >
      <Text style={styles.hint}>
        Kaydedilmiş not değiştirilmez. Yazdığınız düzeltme, notun altına adınız ve tarihle birlikte
        eklenir.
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
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  hint: { ...typography.caption, color: colors.textMuted },
  error: { ...typography.caption, color: colors.danger },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flex: 1 },
});
