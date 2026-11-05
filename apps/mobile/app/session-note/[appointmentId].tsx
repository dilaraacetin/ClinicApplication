import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Badge, Button, Card, EmptyState, ErrorState, Screen, SkeletonList } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { TextField } from '@/components/text-field';
import { usePatientAppointments } from '@/features/appointments/api';
import { useSession } from '@/features/auth/session';
import { useAppointmentNote, useSaveNote, type NoteDraft } from '@/features/notes/api';
import { usePatient } from '@/features/patients/api';
import { supabase } from '@/lib/supabase';
import { formatDate, formatTime } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';
import { useQuery } from '@tanstack/react-query';

/** The four SOAP fields, with the prompts from docs/02-MOBILE.md § 3.8. */
const FIELDS = [
  {
    key: 'subjective',
    letter: 'S',
    title: 'Subjektif',
    subtitle: 'Hastanın ifadesi',
    placeholder: 'Şikayetler, ağrı düzeyi (0–10), günlük yaşam',
  },
  {
    key: 'objective',
    letter: 'O',
    title: 'Objektif',
    subtitle: 'Ölçüm ve gözlem',
    placeholder: 'ROM, kas testi, uygulanan egzersizler, yay ayarı',
  },
  {
    key: 'assessment',
    letter: 'A',
    title: 'Değerlendirme',
    subtitle: 'Klinik yorum',
    placeholder: 'İlerleme, tedaviye yanıt, dikkat edilecekler',
  },
  {
    key: 'plan',
    letter: 'P',
    title: 'Plan',
    subtitle: 'Sonraki adımlar',
    placeholder: 'Sonraki seans hedefi, ev egzersiz programı',
  },
] as const;

const EMPTY: NoteDraft = { subjective: '', objective: '', assessment: '', plan: '' };

/** The header needs the appointment on its own, before any note exists for it. */
function useAppointment(appointmentId: string) {
  return useQuery({
    queryKey: ['appointment', appointmentId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('appointments')
        .select(
          'id, patient_id, starts_at, ends_at, status, room:rooms ( sort_order, floor:floors ( sort_order ) )',
        )
        .eq('id', appointmentId)
        .single();

      if (error) throw error;
      return data;
    },
    enabled: Boolean(appointmentId),
  });
}

export default function SessionNoteScreen() {
  const router = useRouter();
  const { appointmentId } = useLocalSearchParams<{ appointmentId: string }>();
  const id = appointmentId ?? '';
  const { profile, role } = useSession();

  const appointment = useAppointment(id);
  const patientId = appointment.data?.patient_id ?? '';
  const patient = usePatient(patientId);
  const existing = useAppointmentNote(id);
  const history = usePatientAppointments(patientId);
  const saveNote = useSaveNote(id, patientId);

  // Reception has no insert policy on session_notes, so without this they fill
  // in the whole SOAP form and only find out on save. The RPC is still the
  // thing that enforces it; this only stops the wasted typing.
  if (role === 'receptionist') {
    return (
      <Screen>
        <ScreenHeader title="Seans notu" />
        <EmptyState
          title="Seans notu yazma yetkiniz yok"
          description="Seans notlarını yalnızca terapistler ve yönetici yazabilir."
          actionLabel="Geri dön"
          onAction={() => router.back()}
        />
      </Screen>
    );
  }

  if (appointment.isPending || patient.isPending || existing.isPending) {
    return (
      <Screen>
        <ScreenHeader title="Seans notu" />
        <SkeletonList rows={4} rowHeight={100} />
      </Screen>
    );
  }

  if (appointment.isError || patient.isError) {
    return (
      <Screen>
        <ScreenHeader title="Seans notu" />
        <ErrorState onRetry={() => void appointment.refetch()} />
      </Screen>
    );
  }

  const isFinal = existing.data?.status === 'final';

  // "Session n of total": count the patient's completed appointments so far.
  const completedCount = (history.data ?? []).filter((item) => item.status === 'completed').length;
  const sessionNumber = isFinal ? completedCount : completedCount + 1;

  const floorNo = appointment.data.room?.floor?.sort_order;
  const roomNo = appointment.data.room?.sort_order;
  const roomLabel = floorNo != null && roomNo != null ? `K${floorNo}·S${roomNo}` : null;

  function save(draft: NoteDraft, status: 'draft' | 'final') {
    if (!profile) return;
    saveNote.mutate(
      {
        clinicId: profile.clinic_id,
        authorId: profile.id,
        draft,
        status,
        existingNoteId: existing.data?.id,
      },
      { onSuccess: () => router.back() },
    );
  }

  const initialDraft: NoteDraft = existing.data
    ? {
        subjective: existing.data.subjective ?? '',
        objective: existing.data.objective ?? '',
        assessment: existing.data.assessment ?? '',
        plan: existing.data.plan ?? '',
      }
    : EMPTY;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      <Screen>
        <ScreenHeader title={isFinal ? 'Seans notu' : 'Yeni seans notu'} variant="close" centered />

        {/* Context card */}
        <Card tone="primary">
          <Text style={styles.patientName}>{patient.data.fullName}</Text>
          <Text style={styles.context}>
            Seans {sessionNumber}
            {patient.data.totalSessions > 0 ? ` / ${patient.data.totalSessions}` : ''}
            {patient.data.diagnosis ? ` · ${patient.data.diagnosis}` : ''}
          </Text>

          <View style={styles.badgeRow}>
            <Badge
              label={`${formatDate(appointment.data.starts_at)} · ${formatTime(appointment.data.starts_at)}`}
              variant="neutral"
            />
            <Badge label={`Yazan: ${profile?.full_name ?? '—'}`} variant="neutral" />
            {roomLabel ? <Badge label={roomLabel} variant="success" /> : null}
          </View>
        </Card>

        {isFinal ? (
          <Card tone="warning">
            <Text style={styles.lockedTitle}>Bu not kaydedilmiş</Text>
            <Text style={styles.lockedBody}>
              Final seans notu değiştirilemez. Düzeltme gerekiyorsa hasta detayından düzeltme eki
              ekleyin.
            </Text>
          </Card>
        ) : null}

        {/* Keyed by the note id: loading an existing draft remounts the form with
            its values, instead of syncing state inside an effect. */}
        <SoapForm
          key={existing.data?.id ?? 'new'}
          initial={initialDraft}
          readOnly={isFinal}
          onSave={save}
          isSaving={saveNote.isPending}
          savingStatus={saveNote.variables?.status}
          hasError={saveNote.isError}
        />
      </Screen>
    </KeyboardAvoidingView>
  );
}

function SoapForm({
  initial,
  readOnly,
  onSave,
  isSaving,
  savingStatus,
  hasError,
}: Readonly<{
  initial: NoteDraft;
  readOnly: boolean;
  onSave: (draft: NoteDraft, status: 'draft' | 'final') => void;
  isSaving: boolean;
  savingStatus?: 'draft' | 'final';
  hasError: boolean;
}>) {
  const [draft, setDraft] = useState<NoteDraft>(initial);
  const hasContent = Object.values(draft).some((value) => value.trim().length > 0);

  return (
    <>
      {FIELDS.map((field) => (
        <Card key={field.key}>
          <View style={styles.fieldHeader}>
            <View style={styles.letter}>
              <Text style={styles.letterText}>{field.letter}</Text>
            </View>
            <View style={styles.fieldTitles}>
              <Text style={styles.fieldTitle}>{field.title}</Text>
              <Text style={styles.fieldSubtitle}>{field.subtitle}</Text>
            </View>
          </View>

          <TextField
            value={draft[field.key]}
            onChangeText={(value) => setDraft((current) => ({ ...current, [field.key]: value }))}
            placeholder={field.placeholder}
            multiline
            editable={!readOnly}
            containerStyle={styles.fieldInput}
          />
        </Card>
      ))}

      {hasError ? <Text style={styles.error}>Not kaydedilemedi. Tekrar deneyin.</Text> : null}

      {readOnly ? null : (
        <>
          <View style={styles.actions}>
            <Button
              label="Taslak"
              variant="secondary"
              onPress={() => onSave(draft, 'draft')}
              disabled={!hasContent}
              loading={isSaving && savingStatus === 'draft'}
              style={styles.action}
            />
            <Button
              label="✓  Kaydet"
              onPress={() => onSave(draft, 'final')}
              disabled={!hasContent}
              loading={isSaving && savingStatus === 'final'}
              style={styles.action}
            />
          </View>

          <Text style={styles.footer}>
            Kaydet dendiğinde seans paketten düşer ve randevu tamamlandı olarak işaretlenir.
          </Text>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  patientName: { ...typography.h2, color: colors.text },
  context: { ...typography.caption, color: colors.textMuted, marginTop: 2 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.md },

  lockedTitle: { ...typography.h3, color: colors.warningText },
  lockedBody: { ...typography.caption, color: colors.textMuted, marginTop: spacing.xs },

  fieldHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  letter: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letterText: { ...typography.h3, color: colors.primary },
  fieldTitles: { gap: 2 },
  fieldTitle: { ...typography.bodyStrong, color: colors.text },
  fieldSubtitle: { ...typography.caption, color: colors.textMuted },
  fieldInput: { marginTop: spacing.md },

  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flex: 1 },
  footer: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
  error: { ...typography.caption, color: colors.danger },
});
