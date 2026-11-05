import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { tr } from 'date-fns/locale';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Fab,
  Icon,
  Screen,
  SkeletonList,
  StatCard,
} from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { NotificationBell } from '@/features/notifications/notification-bell';
import { useDayAppointments, type Appointment } from '@/features/appointments/api';
import { useAppointmentsRealtime } from '@/features/appointments/use-realtime';
import { useDaySummary } from '@/features/dashboard/api';
import { durationInMinutes } from '@/lib/dates';
import { formatCurrency, formatTime } from '@/lib/format';
import { appointmentStatusLabels } from '@/lib/labels';
import { pastelFor } from '@/lib/palette';
import { colors, radius, spacing, typography } from '@/lib/theme';

export default function DaySummaryScreen() {
  const router = useRouter();
  const today = useMemo(() => new Date(), []);

  const summary = useDaySummary(today);
  const appointments = useDayAppointments(today);
  useAppointmentsRealtime();

  return (
    <>
      {/* Leaves room for the floating action button over the last row. */}
      <Screen bottomInset={72}>
        <ScreenHeader
          title="Günün özeti"
          subtitle={format(today, 'EEEE, d MMMM', { locale: tr })}
          right={<NotificationBell />}
        />

        {summary.isError ? (
          <ErrorState onRetry={() => void summary.refetch()} />
        ) : summary.isPending ? (
          <SkeletonList rows={2} rowHeight={130} />
        ) : (
          <>
            <View style={styles.statRow}>
              <StatCard
                icon="calendarCheck"
                value={String(summary.data.sessionCount)}
                label="Bugünkü seans"
                hint={`${summary.data.completedCount} tamamlandı · ${summary.data.cancelledCount} iptal`}
                style={styles.stat}
              />
              <StatCard
                icon="hourglass"
                value={String(summary.data.endingPackagePatients)}
                label="Paketi bitmek üzere"
                hint="≤ 2 seans kaldı"
                tone="warning"
                onPress={() => router.push('/(tabs)/patients?filter=ending')}
                style={styles.stat}
              />
            </View>

            <Card
              onPress={() => router.push('/(tabs)/patients?filter=debt')}
              accessibilityLabel="Bekleyen ödemeler"
            >
              <View style={styles.paymentRow}>
                <View style={styles.paymentIcon}>
                  <Icon name="payment" size={20} color={colors.danger} />
                </View>

                <View style={styles.paymentText}>
                  <Text style={styles.paymentLabel}>Bekleyen ödeme toplamı</Text>
                  <Text
                    style={[
                      styles.paymentTotal,
                      summary.data.pendingPaymentTotal > 0 && styles.paymentTotalDue,
                    ]}
                  >
                    {formatCurrency(summary.data.pendingPaymentTotal)}
                  </Text>
                </View>

                {summary.data.pendingPaymentPatients > 0 ? (
                  <Badge label={`${summary.data.pendingPaymentPatients} hasta`} variant="danger" />
                ) : null}
                <Icon name="chevron" size={18} color={colors.textMuted} />
              </View>
            </Card>
          </>
        )}

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Bugünkü randevular</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/(tabs)/calendar')}
            hitSlop={8}
          >
            <Text style={styles.link}>Takvimde gör</Text>
          </Pressable>
        </View>

        {appointments.isPending ? (
          <SkeletonList rows={4} />
        ) : appointments.isError ? (
          <ErrorState onRetry={() => void appointments.refetch()} />
        ) : appointments.data.length === 0 ? (
          <EmptyState
            title="Bugün randevu yok"
            description="Yeni bir randevu oluşturarak başlayın."
            actionLabel="Yeni randevu"
            onAction={() => router.push('/appointment/new')}
          />
        ) : (
          <Card style={styles.list}>
            {appointments.data.map((appointment, index) => (
              <AppointmentRow key={appointment.id} appointment={appointment} first={index === 0} />
            ))}
          </Card>
        )}
      </Screen>

      <Fab icon="+" label="Yeni randevu" onPress={() => router.push('/appointment/new')} />
    </>
  );
}

function AppointmentRow({
  appointment,
  first,
}: Readonly<{ appointment: Appointment; first: boolean }>) {
  const router = useRouter();
  const now = new Date();
  const isNow =
    appointment.status !== 'cancelled' &&
    new Date(appointment.startsAt) <= now &&
    now < new Date(appointment.endsAt);
  const isCancelled = appointment.status === 'cancelled';

  // The dot carries the therapist's identity, the same colour the calendar
  // legend uses — not the appointment's status, which the text already says.
  const therapistColor = pastelFor(appointment.therapistName).fg;

  const statusLabel =
    appointment.status === 'planned' ? null : appointmentStatusLabels[appointment.status];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${appointment.patientName}, ${formatTime(appointment.startsAt)}`}
      onPress={() => router.push(`/(tabs)/patients/${appointment.patientId}`)}
      style={({ pressed }) => [
        styles.row,
        !first && styles.rowDivider,
        isNow && styles.rowNow,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={styles.timeColumn}>
        <Text style={[styles.time, isNow && styles.timeNow]}>
          {formatTime(appointment.startsAt)}
        </Text>
        <Text style={styles.duration}>
          {durationInMinutes(appointment.startsAt, appointment.endsAt)} dk
        </Text>
      </View>

      <View style={styles.rowBody}>
        <View style={styles.nameRow}>
          <Text style={[styles.name, isCancelled && styles.nameCancelled]} numberOfLines={1}>
            {appointment.patientName}
          </Text>
          {isNow ? <Badge label="ŞİMDİ" variant="success" /> : null}
          {isCancelled ? <Badge label="İPTAL" variant="danger" /> : null}
        </View>

        <View style={styles.therapistRow}>
          <View style={[styles.dot, { backgroundColor: therapistColor }]} />
          <Text style={styles.therapist} numberOfLines={1}>
            {appointment.therapistName}
            {statusLabel ? ` · ${statusLabel}` : ''}
          </Text>
        </View>
      </View>

      <Text style={styles.roomLabel}>{appointment.roomLabel}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', gap: spacing.md },
  stat: { flex: 1 },

  paymentRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  paymentIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paymentText: { flex: 1, gap: 2 },
  paymentLabel: { ...typography.caption, color: colors.textMuted },
  paymentTotal: { ...typography.h2, color: colors.text },
  paymentTotalDue: { color: colors.danger },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitle: { ...typography.h2, color: colors.text },
  link: { ...typography.caption, color: colors.primary, fontWeight: '600' },

  list: { padding: 0, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  rowNow: { backgroundColor: colors.primarySoft },
  rowPressed: { opacity: 0.85 },
  timeColumn: { width: 52 },
  time: { ...typography.bodyStrong, color: colors.text },
  timeNow: { color: colors.primary },
  duration: { ...typography.caption, color: colors.textMuted },
  rowBody: { flex: 1, gap: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { ...typography.bodyStrong, color: colors.text, flexShrink: 1 },
  nameCancelled: { textDecorationLine: 'line-through', color: colors.textMuted },
  therapistRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 7, height: 7, borderRadius: radius.pill },
  therapist: { ...typography.caption, color: colors.textMuted, flexShrink: 1 },
  roomLabel: {
    ...typography.label,
    color: colors.primary,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
});
