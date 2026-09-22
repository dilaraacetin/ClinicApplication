import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  RoomTag,
  Screen,
  SkeletonList,
} from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useDayAppointments } from '@/features/appointments/api';
import { useSession } from '@/features/auth/session';
import {
  useApproveOvertime,
  useTeamOverview,
  useTherapistOvertime,
  useTherapistPatients,
  useTherapistWeek,
  type OvertimeRecord,
} from '@/features/team/api';
import { WeekChart } from '@/features/team/week-chart';
import { formatDate, formatDuration, formatTime, formatWeekday } from '@/lib/format';
import { appointmentStatusLabels } from '@/lib/labels';
import { colors, minTouchTarget, spacing, typography } from '@/lib/theme';

export default function TherapistDetailScreen() {
  const router = useRouter();
  const { therapistId } = useLocalSearchParams<{ therapistId: string }>();
  const id = therapistId ?? '';
  const { isAdmin } = useSession();
  const today = useMemo(() => new Date(), []);

  const team = useTeamOverview(today);
  const week = useTherapistWeek(id, today);
  const overtime = useTherapistOvertime(id);
  const patients = useTherapistPatients(id);
  const appointments = useDayAppointments(today);

  const [showWeek, setShowWeek] = useState(false);

  const member = (team.data ?? []).find((item) => item.therapistId === id);
  const weekSessionCount = (week.data ?? []).reduce((sum, day) => sum + day.sessionCount, 0);

  // The list screen guards the same way. RLS already limits what comes back,
  // but a deep link should not drop a non-admin into an empty admin shell
  // (docs/02-MOBILE.md § 2).
  if (!isAdmin) {
    return (
      <Screen>
        <ScreenHeader title="Terapist" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="Terapist detayını yalnızca klinik yöneticisi görüntüleyebilir."
        />
      </Screen>
    );
  }

  if (team.isPending || week.isPending) {
    return (
      <Screen>
        <ScreenHeader title="Terapist" />
        <SkeletonList rows={3} rowHeight={140} />
      </Screen>
    );
  }

  if (team.isError || week.isError || !member) {
    return (
      <Screen>
        <ScreenHeader title="Terapist" />
        {member ? (
          <ErrorState onRetry={() => void team.refetch()} />
        ) : (
          <EmptyState
            title="Terapist bulunamadı"
            description="Kayıt kaldırılmış ya da bu bölüme erişiminiz yok olabilir."
          />
        )}
      </Screen>
    );
  }

  const days = week.data;
  const plannedMinutes = days.reduce((sum, day) => sum + day.plannedMinutes, 0);
  const workedMinutes = days.reduce((sum, day) => sum + day.workedMinutes, 0);
  const overtimeMinutes = days.reduce((sum, day) => sum + day.overtimeMinutes, 0);
  const weeklySessions = days.reduce((sum, day) => sum + day.sessionCount, 0);

  const todaySessions = (appointments.data ?? []).filter(
    (appointment) => appointment.therapistId === id,
  );

  const pendingTotal = (overtime.data ?? [])
    .filter((record) => record.status === 'pending')
    .reduce((sum, record) => sum + record.minutes, 0);

  return (
    <Screen>
      <ScreenHeader title={member.fullName} subtitle={member.title ?? undefined} />

      {/* Profile */}
      <Card>
        <View style={styles.profileRow}>
          <Avatar name={member.fullName} size={48} />
          <View style={styles.profileText}>
            <Text style={styles.name}>{member.fullName}</Text>
            <Text style={styles.meta}>
              {member.currentPatientName
                ? `● Şu an seansta · ${member.currentPatientName}`
                : member.nextStartsAt
                  ? `○ Arada · sonraki ${formatTime(member.nextStartsAt)}`
                  : '○ Bugün planlı seans kalmadı'}
            </Text>
          </View>
        </View>

        <View style={styles.numbers}>
          <Figure value={String(member.todaySessions)} label="Bugün seans" />
          <Figure value={String(weeklySessions)} label="Haftalık seans" />
          <Figure value={String((patients.data ?? []).length)} label="Aktif hasta" />
        </View>
      </Card>

      {/* Weekly hours */}
      <Card>
        <Text style={styles.cardTitle}>Haftalık saatler</Text>
        <View style={styles.pills}>
          <Badge label={`Planlanan ${formatDuration(plannedMinutes)}`} variant="neutral" />
          <Badge label={`Gerçekleşen ${formatDuration(workedMinutes)}`} variant="success" />
          <Badge label={`+${formatDuration(overtimeMinutes)} ekstra`} variant="warning" />
        </View>
        <View style={styles.chart}>
          <WeekChart days={days} />
        </View>
      </Card>

      {/* Overtime */}
      <Card>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Ekstra mesai</Text>
          {pendingTotal > 0 ? (
            <Badge label={`Toplam +${formatDuration(pendingTotal)}`} variant="warning" />
          ) : null}
        </View>

        {overtime.isPending ? (
          <SkeletonList rows={2} rowHeight={56} />
        ) : (overtime.data ?? []).length === 0 ? (
          <Text style={styles.meta}>Kayıtlı ekstra mesai yok.</Text>
        ) : (
          (overtime.data ?? []).map((record) => (
            <OvertimeRow key={record.id} record={record} therapistId={id} canApprove={isAdmin} />
          ))
        )}
      </Card>

      {/* Today's sessions */}
      <Card>
        <Text style={styles.cardTitle}>Verdiği seanslar · Bugün</Text>
        {appointments.isPending ? (
          <SkeletonList rows={2} rowHeight={40} />
        ) : todaySessions.length === 0 ? (
          <Text style={styles.meta}>Bugün seansı yok.</Text>
        ) : (
          todaySessions.map((appointment) => (
            <View key={appointment.id} style={styles.sessionRow}>
              <Text style={styles.sessionTime}>{formatTime(appointment.startsAt)}</Text>
              <View style={styles.sessionBody}>
                <Text style={styles.sessionName} numberOfLines={1}>
                  {appointment.patientName}
                </Text>
                <Text style={styles.miniLabel}>
                  {appointmentStatusLabels[appointment.status] ?? appointment.status}
                </Text>
              </View>
              <RoomTag label={appointment.roomLabel} size="sm" />
            </View>
          ))
        )}

        {/* There is no week-sessions screen in the spec, so the link opens the
            per-day breakdown that get_therapist_week already returns rather
            than navigating somewhere that does not exist. */}
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowWeek((value) => !value)}
          style={styles.weekLink}
        >
          <Text style={styles.link}>
            Haftanın tüm seansları ({weekSessionCount}) {showWeek ? '˄' : '˅'}
          </Text>
        </Pressable>

        {showWeek
          ? (week.data ?? []).map((day) => (
              <View key={day.day} style={styles.sessionRow}>
                <Text style={styles.sessionTime}>{formatWeekday(day.day)}</Text>
                <View style={styles.sessionBody}>
                  <Text style={styles.miniLabel}>
                    {day.sessionCount > 0 ? `${day.sessionCount} seans` : 'Seans yok'}
                  </Text>
                </View>
              </View>
            ))
          : null}
      </Card>

      {/* Patients */}
      <Card>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Çalıştığı hastalar</Text>
          <Text style={styles.meta}>{(patients.data ?? []).length} aktif</Text>
        </View>

        {patients.isPending ? (
          <SkeletonList rows={3} rowHeight={40} />
        ) : (patients.data ?? []).length === 0 ? (
          <Text style={styles.meta}>Bu terapiste atanmış hasta yok.</Text>
        ) : (
          (patients.data ?? []).map((patient) => (
            <Pressable
              key={patient.id}
              accessibilityRole="button"
              accessibilityLabel={patient.fullName}
              onPress={() => router.push(`/(tabs)/patients/${patient.id}`)}
              style={styles.patientRow}
            >
              <Avatar name={patient.fullName} size={32} />
              <View style={styles.patientBody}>
                <Text style={styles.sessionName} numberOfLines={1}>
                  {patient.fullName}
                </Text>
                <Text style={styles.miniLabel} numberOfLines={1}>
                  {patient.diagnosis ?? 'Tanı girilmemiş'}
                </Text>
              </View>
              {patient.totalSessions > 0 ? (
                <Badge
                  label={`${patient.usedSessions}/${patient.totalSessions}`}
                  variant={patient.remainingSessions <= 2 ? 'warning' : 'success'}
                />
              ) : null}
            </Pressable>
          ))
        )}
      </Card>
    </Screen>
  );
}

function Figure({ value, label }: Readonly<{ value: string; label: string }>) {
  return (
    <View style={styles.figure}>
      <Text style={styles.figureValue}>{value}</Text>
      <Text style={styles.miniLabel}>{label}</Text>
    </View>
  );
}

function OvertimeRow({
  record,
  therapistId,
  canApprove,
}: Readonly<{ record: OvertimeRecord; therapistId: string; canApprove: boolean }>) {
  const approve = useApproveOvertime(therapistId);

  const range =
    record.sessionStartsAt && record.sessionEndsAt
      ? `${formatTime(record.sessionStartsAt)}–${formatTime(record.sessionEndsAt)}`
      : null;

  return (
    <View style={styles.overtimeRow}>
      <View style={styles.overtimeBody}>
        <Text style={styles.sessionName}>
          {formatDate(record.workDate)}
          {range ? ` · ${range}` : ''}
        </Text>
        {record.description ? (
          <Text style={styles.miniLabel} numberOfLines={2}>
            {record.description}
          </Text>
        ) : null}
        {record.status === 'approved' && record.approvedByName ? (
          <Text style={styles.approved}>Onaylandı · {record.approvedByName}</Text>
        ) : null}
        {record.status === 'rejected' ? <Text style={styles.rejected}>Reddedildi</Text> : null}
      </View>

      <View style={styles.overtimeEnd}>
        <Badge label={`+${formatDuration(record.minutes)}`} variant="warning" />
        {record.status === 'pending' && canApprove ? (
          <View style={styles.overtimeActions}>
            <Button
              label="Onayla"
              onPress={() => approve.mutate({ id: record.id, approved: true })}
              loading={approve.isPending && approve.variables?.approved === true}
              style={styles.overtimeButton}
            />
            <Button
              label="Reddet"
              variant="ghost"
              onPress={() => approve.mutate({ id: record.id, approved: false })}
              loading={approve.isPending && approve.variables?.approved === false}
              style={styles.overtimeButton}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  weekLink: { marginTop: spacing.md, minHeight: minTouchTarget, justifyContent: 'center' },
  link: { ...typography.caption, color: colors.primary },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  profileText: { flex: 1, gap: 2 },
  name: { ...typography.h3, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },

  numbers: {
    flexDirection: 'row',
    marginTop: spacing.lg,
    paddingTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  figure: { flex: 1, gap: 2 },
  figureValue: { ...typography.h2, color: colors.text },
  miniLabel: { ...typography.label, color: colors.textMuted, fontWeight: '400' },

  cardTitle: { ...typography.h3, color: colors.text },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.md },
  chart: { marginTop: spacing.lg },

  overtimeRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  overtimeBody: { flex: 1, gap: 2 },
  overtimeEnd: { alignItems: 'flex-end', gap: spacing.xs },
  overtimeActions: { gap: spacing.xs },
  overtimeButton: { paddingHorizontal: spacing.md, minHeight: 36 },
  approved: { ...typography.label, color: colors.primary },
  rejected: { ...typography.label, color: colors.danger },

  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  sessionTime: { ...typography.bodyStrong, color: colors.text, width: 48 },
  sessionBody: { flex: 1, gap: 2 },
  sessionName: { ...typography.bodyStrong, color: colors.text },

  patientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  patientBody: { flex: 1, gap: 2 },
});
