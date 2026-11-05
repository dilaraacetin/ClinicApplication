import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Button } from '@/components';
import { TextField } from '@/components/text-field';
import { useUpdateAssessment } from './api';
import { assessmentFields } from '@/lib/labels';
import { colors, spacing, typography } from '@/lib/theme';

type Props = {
  patientId: string;
  patientName?: string;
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
export function AssessmentSheet({ patientId, patientName, open, assessment, onClose }: Props) {
  const updateAssessment = useUpdateAssessment(patientId);
  // Keyed by `open` at the call site, so the form starts from the stored values
  // each time it is opened rather than syncing them in an effect.
  const [values, setValues] = useState(() => toFormState(assessment));

  function close() {
    updateAssessment.reset();
    onClose();
  }

  return (
    <BottomSheet
      visible={open}
      onClose={close}
      title="İlk değerlendirme"
      subtitle={patientName}
      footer={
        <View style={styles.actions}>
          <Button label="Vazgeç" variant="secondary" onPress={close} style={styles.action} />
          <Button
            label="Kaydet"
            onPress={() => updateAssessment.mutate(values, { onSuccess: close })}
            loading={updateAssessment.isPending}
            style={styles.action}
          />
        </View>
      }
    >
      {assessmentFields.map((field) => (
        <TextField
          key={field.key}
          label={field.label}
          value={values[field.key] ?? ''}
          onChangeText={(text) => setValues((prev) => ({ ...prev, [field.key]: text }))}
          placeholder={field.placeholder}
        />
      ))}

      {updateAssessment.isError ? (
        <Text style={styles.error}>Değerlendirme kaydedilemedi. Tekrar deneyin.</Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  error: { ...typography.caption, color: colors.danger },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flex: 1 },
});
