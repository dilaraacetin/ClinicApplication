import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Button } from '@/components';
import { TextField } from '@/components/text-field';
import { useCancelAppointment, type Appointment } from './api';
import { usePatient } from '@/features/patients/api';
import { durationInMinutes } from '@/lib/dates';
import { formatDate, formatTime } from '@/lib/format';
import { appointmentStatusLabels } from '@/lib/labels';
import { colors, radius, spacing, typography } from '@/lib/theme';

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
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Kapat" />

      <View style={styles.sheet}>
        <View style={styles.grabber} />

        <View style={styles.header}>
          <Text style={styles.name} numberOfLines={1}>
            {appointment.patientName}
          </Text>
          <Badge
            label={appointmentStatusLabels[appointment.status] ?? appointment.status}
            variant={
              isCancelled ? 'danger' : appointment.status === 'completed' ? 'success' : 'neutral'
            }
          />
        </View>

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
            {!isCancelled ? (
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
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(43,43,40,0.35)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    paddingBottom: spacing.xxxl,
    gap: spacing.sm,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  name: { ...typography.h2, color: colors.text, flexShrink: 1 },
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
