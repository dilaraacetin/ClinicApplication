import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Card, EmptyState, ErrorState, Screen, SkeletonList, StatCard } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useDayAppointments, type Appointment } from '@/features/appointments/api';
import { useAppointmentsRealtime } from '@/features/appointments/use-realtime';
import { useDaySummary } from '@/features/dashboard/api';
import { durationInMinutes } from '@/lib/dates';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

export default function DaySummaryScreen() {
  const router = useRouter();
  const today = useMemo(() => new Date(), []);

  const summary = useDaySummary(today);
  const appointments = useDayAppointments(today);
  useAppointmentsRealtime();

  return (
    <Screen>
      <ScreenHeader title="Günün özeti" subtitle={formatDate(today)} />

      {summary.isError ? (
        <ErrorState onRetry={() => void summary.refetch()} />
      ) : summary.isPending ? (
        <SkeletonList rows={2} rowHeight={110} />
      ) : (
        <>
          <View style={styles.statRow}>
            <StatCard
              value={String(summary.data.sessionCount)}
              label="Bugünkü seans"
              hint={`${summary.data.completedCount} tamamlandı · ${summary.data.cancelledCount} iptal`}
              style={styles.stat}
            />
            <StatCard
              value={String(summary.data.endingPackagePatients)}
              label="Paketi bitmek üzere"
              hint="≤ 2 seans kaldı"
              tone="warning"
              onPress={() => router.push('/(tabs)/patients?filter=ending')}
              style={styles.stat}
            />
          </View>

          <Card
            tone={summary.data.pendingPaymentTotal > 0 ? 'danger' : 'surface'}
            onPress={() => router.push('/(tabs)/patients?filter=debt')}
            accessibilityLabel="Bekleyen ödemeler"
          >
            <View style={styles.paymentRow}>
              <View style={styles.paymentText}>
                <Text style={styles.paymentLabel}>Bekleyen ödeme</Text>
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
            </View>
          </Card>
        </>
      )}

      <Text style={styles.sectionTitle}>Randevular</Text>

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
        <View style={styles.list}>
          {appointments.data.map((appointment) => (
            <AppointmentRow key={appointment.id} appointment={appointment} />
          ))}
        </View>
      )}
    </Screen>
  );
}

function AppointmentRow({ appointment }: { appointment: Appointment }) {
  const router = useRouter();
  const now = new Date();
  const isNow =
    appointment.status !== 'cancelled' &&
    new Date(appointment.startsAt) <= now &&
    now < new Date(appointment.endsAt);

  const dotStyle =
    appointment.status === 'completed' || isNow
      ? styles.dotActive
      : appointment.status === 'cancelled'
        ? styles.dotCancelled
        : styles.dotPlanned;

  return (
    <Card
      tone={isNow ? 'primary' : 'surface'}
      onPress={() => router.push(`/(tabs)/patients/${appointment.patientId}`)}
      accessibilityLabel={`${appointment.patientName}, ${formatTime(appointment.startsAt)}`}
      style={styles.row}
    >
      <View style={styles.timeColumn}>
        <Text style={styles.time}>{formatTime(appointment.startsAt)}</Text>
        <Text style={styles.duration}>
          {durationInMinutes(appointment.startsAt, appointment.endsAt)} dk
        </Text>
      </View>

      <View style={styles.rowBody}>
        <View style={styles.nameRow}>
          <View style={[styles.dot, dotStyle]} />
          <Text
            style={[styles.name, appointment.status === 'cancelled' && styles.nameCancelled]}
            numberOfLines={1}
          >
            {appointment.patientName}
          </Text>
        </View>
        <Text style={styles.therapist} numberOfLines={1}>
          {appointment.therapistName}
        </Text>
      </View>

      <View style={styles.rowEnd}>
        {isNow ? <Badge label="ŞİMDİ" variant="success" /> : null}
        {appointment.status === 'cancelled' ? <Badge label="İPTAL" variant="danger" /> : null}
        <Text style={styles.roomLabel}>{appointment.roomLabel}</Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', gap: spacing.md },
  stat: { flex: 1 },

  paymentRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  paymentText: { gap: 2 },
  paymentLabel: { ...typography.caption, color: colors.textMuted },
  paymentTotal: { ...typography.h2, color: colors.text },
  paymentTotalDue: { color: colors.danger },

  sectionTitle: { ...typography.h2, color: colors.text },
  list: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  timeColumn: { width: 56 },
  time: { ...typography.bodyStrong, color: colors.text },
  duration: { ...typography.caption, color: colors.textMuted },
  rowBody: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: radius.pill },
  dotActive: { backgroundColor: colors.primary },
  dotPlanned: { backgroundColor: colors.textMuted },
  dotCancelled: { backgroundColor: colors.danger },
  name: { ...typography.bodyStrong, color: colors.text, flexShrink: 1 },
  nameCancelled: { textDecorationLine: 'line-through', color: colors.textMuted },
  therapist: { ...typography.caption, color: colors.textMuted, marginLeft: spacing.lg },
  rowEnd: { alignItems: 'flex-end', gap: spacing.xs },
  roomLabel: { ...typography.label, color: colors.primary },
});
