import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import {
  BottomSheet,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  RoomTag,
  Screen,
  SkeletonList,
} from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useSession } from '@/features/auth/session';
import { useTherapists } from '@/features/patients/api';
import {
  useEmployee,
  useFutureAppointments,
  useReassignAppointment,
  type FutureAppointment,
} from '@/features/team/employees';
import { formatDate, formatTime } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

/**
 * Reassigning what a retiring therapist leaves behind (docs/04 § 3.3).
 *
 * Deactivating does not cancel these: the patients still have an appointment,
 * and dropping them quietly would be the app making a decision the clinic has
 * to make. So they are listed, and moved one at a time.
 */
export default function ReassignScreen() {
  const { therapistId } = useLocalSearchParams<{ therapistId: string }>();
  const { isAdmin } = useSession();

  const employee = useEmployee(therapistId);
  const appointments = useFutureAppointments(therapistId);
  const [picking, setPicking] = useState<FutureAppointment | null>(null);

  if (!isAdmin) {
    return (
      <Screen safeAreaBottom={false}>
        <ScreenHeader title="Randevuları yeniden ata" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="Randevuları yalnızca klinik yöneticisi taşıyabilir."
        />
      </Screen>
    );
  }

  const list = appointments.data ?? [];

  return (
    <Screen safeAreaBottom={false}>
      <ScreenHeader
        title="Randevuları yeniden ata"
        subtitle={employee.data?.fullName ?? undefined}
      />

      {appointments.isPending ? (
        <SkeletonList rows={3} rowHeight={72} />
      ) : appointments.isError ? (
        <ErrorState onRetry={() => void appointments.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          title="Taşınacak randevu kalmadı"
          description="Bu çalışanın gelecek tarihli randevusu yok."
        />
      ) : (
        <>
          <View style={styles.note}>
            <Icon name="bell" size={14} color={colors.warningText} />
            <Text style={styles.noteText}>
              Bu randevular iptal edilmedi. Her birini başka bir terapiste taşıyın.
            </Text>
          </View>

          <Card>
            {list.map((appointment, index) => (
              <Pressable
                key={appointment.id}
                accessibilityRole="button"
                accessibilityLabel={`${appointment.patientName}, ${formatDate(appointment.startsAt)}`}
                onPress={() => setPicking(appointment)}
                style={[styles.row, index < list.length - 1 && styles.rowDivider]}
              >
                <View style={styles.rowText}>
                  <Text style={styles.name}>{appointment.patientName}</Text>
                  <Text style={styles.meta}>
                    {formatDate(appointment.startsAt)} · {formatTime(appointment.startsAt)}–
                    {formatTime(appointment.endsAt)}
                  </Text>
                </View>
                <RoomTag label={appointment.roomLabel} />
                <Icon name="chevron" size={18} color={colors.textMuted} />
              </Pressable>
            ))}
          </Card>
        </>
      )}

      <TherapistPicker
        appointment={picking}
        currentTherapistId={therapistId}
        onClose={() => setPicking(null)}
      />
    </Screen>
  );
}

function TherapistPicker({
  appointment,
  currentTherapistId,
  onClose,
}: Readonly<{
  appointment: FutureAppointment | null;
  currentTherapistId: string;
  onClose: () => void;
}>) {
  const therapists = useTherapists();
  const reassign = useReassignAppointment(currentTherapistId);

  function close() {
    reassign.reset();
    onClose();
  }

  // `useTherapists` already returns only active people, so a retired colleague
  // cannot be handed the work of another retired colleague.
  const options = (therapists.data ?? []).filter(
    (therapist) => therapist.id !== currentTherapistId,
  );

  return (
    <BottomSheet
      visible={appointment !== null}
      onClose={close}
      title="Yeni terapist"
      subtitle={
        appointment
          ? `${appointment.patientName} · ${formatDate(appointment.startsAt)} ${formatTime(appointment.startsAt)}`
          : undefined
      }
    >
      {options.map((therapist) => (
        <Pressable
          key={therapist.id}
          accessibilityRole="button"
          disabled={reassign.isPending}
          onPress={() =>
            appointment &&
            reassign.mutate(
              { appointmentId: appointment.id, therapistId: therapist.id },
              { onSuccess: close },
            )
          }
          style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
        >
          <View style={styles.rowText}>
            <Text style={styles.name}>{therapist.full_name}</Text>
            {therapist.title ? <Text style={styles.meta}>{therapist.title}</Text> : null}
          </View>
          <Icon name="chevron" size={18} color={colors.textMuted} />
        </Pressable>
      ))}

      {options.length === 0 ? (
        <Text style={styles.meta}>Taşınabilecek başka aktif terapist yok.</Text>
      ) : null}

      {reassign.isError ? <Text style={styles.error}>{reassign.error.message}</Text> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  noteText: { ...typography.caption, color: colors.warningText, flex: 1 },

  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowText: { flex: 1, gap: 2 },
  name: { ...typography.bodyStrong, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },

  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  optionPressed: { backgroundColor: colors.neutralSoft },
  error: { ...typography.caption, color: colors.danger },
});
