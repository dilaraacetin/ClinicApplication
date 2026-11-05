import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Button } from '@/components';
import { TextField } from '@/components/text-field';
import { useCreatePatient, useTherapists, type Gender } from './api';
import { useSession } from '@/features/auth/session';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  onCreated: (patientId: string) => void;
};

const GENDERS: { key: Gender; label: string }[] = [
  { key: 'female', label: 'Kadın' },
  { key: 'male', label: 'Erkek' },
  { key: 'other', label: 'Belirtmek istemiyor' },
];

/** Minimal new-patient form; the full assessment is filled in on the detail screen. */
export function NewPatientSheet({ visible, onClose, onCreated }: Props) {
  const { profile } = useSession();
  const therapists = useTherapists();
  const createPatient = useCreatePatient();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [therapistId, setTherapistId] = useState<string | null>(null);
  // Printed on the patient report's identity block; optional, so "other" and
  // "unstated" stay distinguishable.
  const [gender, setGender] = useState<Gender | null>(null);

  function reset() {
    setFullName('');
    setPhone('');
    setDiagnosis('');
    setTherapistId(null);
    setGender(null);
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
        gender,
      },
      {
        onSuccess: (id) => {
          reset();
          onCreated(id);
        },
      },
    );
  }

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title="Yeni hasta"
      footer={
        <Button
          label="Kaydet"
          onPress={submit}
          disabled={fullName.trim().length === 0}
          loading={createPatient.isPending}
          fullWidth
        />
      }
    >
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
        <Text style={styles.label}>Cinsiyet</Text>
        <View style={styles.options}>
          {GENDERS.map((option) => {
            const selected = gender === option.key;
            return (
              <Pressable
                key={option.key}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setGender(selected ? null : option.key)}
                style={[styles.option, selected && styles.optionSelected]}
              >
                <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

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
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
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
