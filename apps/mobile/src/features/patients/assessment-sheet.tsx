import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components';
import { TextField } from '@/components/text-field';
import { useUpdateAssessment } from './api';
import { assessmentFields } from '@/lib/labels';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Props = {
  patientId: string;
  open: boolean;
  /** Current values, keyed as stored in patients.initial_assessment. */
  assessment: Record<string, unknown> | null;
  onClose: () => void;
};

function toFormState(assessment: Record<string, unknown> | null) {
  return Object.fromEntries(
    assessmentFields.map((field) => [field.key, String(assessment?.[field.key] ?? '')]),
  ) as Record<string, string>;
}

/** The initial assessment form — the "Değerlendirme" tab's edit mode. */
export function AssessmentSheet({ patientId, open, assessment, onClose }: Props) {
  const updateAssessment = useUpdateAssessment(patientId);
  // Keyed by `open` at the call site, so the form starts from the stored values
  // each time it is opened rather than syncing them in an effect.
  const [values, setValues] = useState(() => toFormState(assessment));

  function close() {
    updateAssessment.reset();
    onClose();
  }

  if (!open) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Kapat" />

      <View style={styles.sheet}>
        <Text style={styles.title}>İlk değerlendirme</Text>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
          {assessmentFields.map((field) => (
            <TextField
              key={field.key}
              label={field.label}
              value={values[field.key] ?? ''}
              onChangeText={(text) => setValues((prev) => ({ ...prev, [field.key]: text }))}
              placeholder={field.placeholder}
            />
          ))}
        </ScrollView>

        {updateAssessment.isError ? (
          <Text style={styles.error}>Değerlendirme kaydedilemedi. Tekrar deneyin.</Text>
        ) : null}

        <View style={styles.actions}>
          <Button label="Vazgeç" variant="secondary" onPress={close} />
          <Button
            label="Kaydet"
            onPress={() => updateAssessment.mutate(values, { onSuccess: close })}
            loading={updateAssessment.isPending}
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
    maxHeight: '85%',
  },
  title: { ...typography.h2, color: colors.text },
  form: { gap: spacing.md, paddingBottom: spacing.md },
  error: { ...typography.caption, color: colors.danger },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.md,
  },
});
