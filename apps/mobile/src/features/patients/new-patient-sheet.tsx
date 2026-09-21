import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components';
import { TextField } from '@/components/text-field';
import { useCreatePatient, useTherapists } from './api';
import { useSession } from '@/features/auth/session';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  onCreated: (patientId: string) => void;
};

/** Minimal new-patient form; the full assessment is filled in on the detail screen. */
export function NewPatientSheet({ visible, onClose, onCreated }: Props) {
  const { profile } = useSession();
  const therapists = useTherapists();
  const createPatient = useCreatePatient();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [therapistId, setTherapistId] = useState<string | null>(null);

  function reset() {
    setFullName('');
    setPhone('');
    setDiagnosis('');
    setTherapistId(null);
    createPatient.reset();
  }

  function close() {
    reset();
    onClose();
  }

  function submit() {
    if (!profile) return;
    createPatient.mutate(
      {
        clinicId: profile.clinic_id,
        fullName: fullName.trim(),
        phone: phone.trim() || null,
        diagnosis: diagnosis.trim() || null,
        primaryTherapistId: therapistId,
      },
      {
        onSuccess: (id) => {
          reset();
          onCreated(id);
        },
      },
    );
  }

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Kapat" />

      <View style={styles.sheet}>
        <View style={styles.grabber} />
        <Text style={styles.title}>Yeni hasta</Text>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
          <TextField
            label="Ad soyad"
            value={fullName}
            onChangeText={setFullName}
            placeholder="Ayşe Yılmaz"
            autoFocus
          />
          <TextField
            label="Telefon"
            value={phone}
            onChangeText={setPhone}
            placeholder="0532 000 00 00"
            keyboardType="phone-pad"
          />
          <TextField
            label="Tanı"
            value={diagnosis}
            onChangeText={setDiagnosis}
            placeholder="Örn. lomber disk hernisi"
          />

          <View style={styles.field}>
            <Text style={styles.label}>Asıl terapist</Text>
            <View style={styles.options}>
              {(therapists.data ?? []).map((therapist) => {
                const selected = therapistId === therapist.id;
                return (
                  <Pressable
                    key={therapist.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setTherapistId(selected ? null : therapist.id)}
                    style={[styles.option, selected && styles.optionSelected]}
                  >
                    <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                      {therapist.full_name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {createPatient.isError ? (
            <Text style={styles.error}>Hasta kaydedilemedi. Tekrar deneyin.</Text>
          ) : null}
        </ScrollView>

        <Button
          label="Kaydet"
          onPress={submit}
          disabled={fullName.trim().length === 0}
          loading={createPatient.isPending}
          fullWidth
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(43,43,40,0.35)' },
  sheet: {
    maxHeight: '85%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
  },
  title: { ...typography.h2, color: colors.text },
  form: { gap: spacing.lg, paddingBottom: spacing.lg },
  field: { gap: spacing.xs },
  label: { ...typography.bodyStrong, color: colors.text },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  option: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralSoft,
  },
  optionSelected: { backgroundColor: colors.primarySoft },
  optionLabel: { ...typography.caption, color: colors.textMuted },
  optionLabelSelected: { color: colors.primary, fontWeight: '600' },
  error: { ...typography.caption, color: colors.danger },
});
