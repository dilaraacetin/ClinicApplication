import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, BottomSheet, Button } from '@/components';
import { TextField } from '@/components/text-field';
import { useCancelAppointment, type Appointment } from './api';
import { useSession } from '@/features/auth/session';
import { usePatient } from '@/features/patients/api';
import { durationInMinutes } from '@/lib/dates';
import { formatDate, formatTime } from '@/lib/format';
import { appointmentStatusLabels } from '@/lib/labels';
import { colors, spacing, typography } from '@/lib/theme';

type Props = {
  appointment: Appointment | null;
  onClose: () => void;
};

/**
 * Bottom sheet shown when a calendar block is tapped: the appointment's details
 * plus the three actions from docs/02-MOBILE.md § 3.4.
 */
export function AppointmentSheet({ appointment, onClose }: Props) {
  const router = useRouter();
  const { role } = useSession();
  const cancel = useCancelAppointment();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');

  const patient = usePatient(appointment?.patientId ?? '');

  function close() {
    setCancelling(false);
    setReason('');
    cancel.reset();
    onClose();
  }

  if (!appointment) return null;

  const isCancelled = appointment.status === 'cancelled';

  return (
    <BottomSheet
      visible
      onClose={close}
      title={appointment.patientName}
      subtitle={appointmentStatusLabels[appointment.status] ?? appointment.status}
    >
      <Text style={styles.meta}>
        {formatDate(appointment.startsAt)} · {formatTime(appointment.startsAt)}–
        {formatTime(appointment.endsAt)} (
        {durationInMinutes(appointment.startsAt, appointment.endsAt)} dk)
      </Text>
      <Text style={styles.meta}>
        {appointment.therapistName} · {appointment.roomLabel}
      </Text>

      {patient.data ? (
        <View style={styles.packageRow}>
          <Text style={styles.meta}>Kalan seans</Text>
          <Badge
            label={`${patient.data.usedSessions}/${patient.data.totalSessions}`}
            variant={patient.data.remainingSessions <= 2 ? 'warning' : 'success'}
          />
        </View>
      ) : null}

      {appointment.cancelledReason ? (
        <Text style={styles.reason}>İptal gerekçesi: {appointment.cancelledReason}</Text>
      ) : null}

      {cancelling ? (
        <View style={styles.actions}>
          <TextField
            label="İptal gerekçesi"
            value={reason}
            onChangeText={setReason}
            placeholder="Örn. hasta rahatsızlandı"
            autoFocus
          />
          <Button
            label="İptali onayla"
            variant="danger"
            loading={cancel.isPending}
            disabled={reason.trim().length === 0}
            onPress={() =>
              cancel.mutate({ id: appointment.id, reason: reason.trim() }, { onSuccess: close })
            }
            fullWidth
          />
          <Button label="Vazgeç" variant="ghost" onPress={() => setCancelling(false)} fullWidth />
        </View>
      ) : (
        <View style={styles.actions}>
          {!isCancelled && role !== 'receptionist' ? (
            <Button
              label="Seans notu yaz"
              onPress={() => {
                close();
                router.push(`/session-note/${appointment.id}`);
              }}
              fullWidth
            />
          ) : null}
          <Button
            label="Hasta detayı"
            variant="secondary"
            onPress={() => {
              close();
              router.push(`/(tabs)/patients/${appointment.patientId}`);
            }}
            fullWidth
          />
          {!isCancelled ? (
            <Button
              label="İptal et"
              variant="danger"
              onPress={() => setCancelling(true)}
              fullWidth
            />
          ) : null}
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  meta: { ...typography.caption, color: colors.textMuted },
  packageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  reason: { ...typography.caption, color: colors.danger },
  actions: { gap: spacing.sm, marginTop: spacing.lg },
});
