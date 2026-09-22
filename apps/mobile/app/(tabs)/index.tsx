import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AdminOnly, Badge, Button, Card, ErrorState, Screen, SkeletonList } from '@/components';
import { liveStatus, useDayAppointments, type Appointment } from '@/features/appointments/api';
import { useAppointmentsRealtime } from '@/features/appointments/use-realtime';
import { useSession } from '@/features/auth/session';
import { useRooms, groupByFloor, type Room } from '@/features/clinic/api';
import { useDaySummary } from '@/features/dashboard/api';
import { usePendingOvertimeCount } from '@/features/team/api';
import { formatTime } from '@/lib/format';
import { roleLabels } from '@/lib/labels';
import { colors, radius, spacing, tabBarHeight, typography } from '@/lib/theme';

export default function PanelScreen() {
  const router = useRouter();
  const { profile, role } = useSession();
  const today = useMemo(() => new Date(), []);

  const appointments = useDayAppointments(today);
  const summary = useDaySummary(today);
  const rooms = useRooms();
  // Admin-only figure; RLS returns 0 rows for everyone else.
  const pendingOvertime = usePendingOvertimeCount();
  // The live status card is only "live" if it hears about new bookings.
  useAppointmentsRealtime();

  if (appointments.isError) {
    return (
      <Screen bottomInset={tabBarHeight}>
        <ErrorState onRetry={() => void appointments.refetch()} />
      </Screen>
    );
  }

  const list = appointments.data ?? [];
  const { current, next, inProgressCount } = liveStatus(list);

  return (
    <Screen bottomInset={tabBarHeight}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.greeting} numberOfLines={1}>
            Hoş geldin, {profile?.full_name?.split(' ')[0] ?? '—'}
          </Text>
          <Text style={styles.clinic}>Denge Fizyoterapi & Reformer</Text>
        </View>
        {role ? <Badge label={roleLabels[role]} variant="success" /> : null}
      </View>

      {/* Live status */}
      <Card tone="primary">
        <View style={styles.liveHeader}>
          <Text style={styles.liveNow}>ŞU AN · {formatTime(new Date())}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/day-summary')}
            hitSlop={8}
          >
            <Text style={styles.link}>Günün özeti ›</Text>
          </Pressable>
        </View>

        {appointments.isPending ? (
          <SkeletonList rows={1} rowHeight={48} />
        ) : (
          <>
            <Text style={styles.liveCount}>
              {inProgressCount > 0
                ? `${inProgressCount} seans devam ediyor`
                : 'Şu an devam eden seans yok'}
            </Text>
            {current.length > 0 ? (
              <Text style={styles.liveDetail} numberOfLines={1}>
                {current.map((a) => `${a.patientName} ${a.roomLabel}`).join(' · ')}
              </Text>
            ) : null}
            <Text style={styles.liveDetail} numberOfLines={1}>
              {next
                ? `Sonraki: ${formatTime(next.startsAt)} · ${next.patientName} ${next.roomLabel}`
                : 'Bugün başka randevu yok'}
            </Text>
          </>
        )}
      </Card>

      {/* The one coral CTA on this screen */}
      <Button label="Yeni randevu" onPress={() => router.push('/appointment/new')} fullWidth />

      {/* Actions */}
      <View style={styles.grid}>
        <Action label="Günün özeti" onPress={() => router.push('/day-summary')} />
        <Action label="Takvim" onPress={() => router.push('/(tabs)/calendar')} />
        <Action label="Hastalar" onPress={() => router.push('/(tabs)/patients')} />
        <AdminOnly>
          <Action
            label="Ekip & mesai"
            badge={pendingOvertime.data}
            badgeVariant="warning"
            onPress={() => router.push('/team')}
          />
        </AdminOnly>
        <Action
          label="Ödeme al"
          badge={summary.data?.pendingPaymentPatients}
          badgeVariant="danger"
          onPress={() => router.push('/(tabs)/patients?filter=debt')}
        />
        <Action
          label="Paketler"
          badge={summary.data?.endingPackagePatients}
          badgeVariant="warning"
          onPress={() => router.push('/(tabs)/patients?filter=ending')}
        />
        <Action label="Yeni hasta" onPress={() => router.push('/(tabs)/patients?new=1')} />
        {/* The common case is "I just finished this session, write it up", so
            this jumps straight to the session in progress and falls back to the
            next one; with neither, the calendar is where you pick a session. */}
        <Action
          label="Seans notu"
          onPress={() => {
            const target = current[0] ?? next;
            router.push(target ? `/session-note/${target.id}` : '/(tabs)/calendar');
          }}
        />
      </View>

      {/* Room occupancy per floor */}
      <Text style={styles.sectionTitle}>Salon durumu</Text>
      {rooms.isPending ? (
        <SkeletonList rows={2} rowHeight={72} />
      ) : (
        groupByFloor(rooms.data ?? []).map((floor) => (
          <View key={floor.id} style={styles.floor}>
            <Text style={styles.floorName}>{floor.name}</Text>
            <View style={styles.roomRow}>
              {floor.rooms.map((room) => (
                <RoomStatus key={room.id} room={room} appointments={list} />
              ))}
            </View>
          </View>
        ))
      )}
    </Screen>
  );
}

function Action({
  label,
  onPress,
  badge,
  badgeVariant = 'neutral',
}: {
  label: string;
  onPress: () => void;
  badge?: number;
  badgeVariant?: 'neutral' | 'danger' | 'warning';
}) {
  return (
    <Card onPress={onPress} accessibilityLabel={label} style={styles.action}>
      <Text style={styles.actionLabel} numberOfLines={2}>
        {label}
      </Text>
      {badge && badge > 0 ? (
        <Badge label={String(badge)} variant={badgeVariant} style={styles.actionBadge} />
      ) : null}
    </Card>
  );
}

/** Occupied rooms show the patient; free rooms show when they fill up next. */
function RoomStatus({ room, appointments }: { room: Room; appointments: Appointment[] }) {
  const now = new Date();
  const roomAppointments = appointments.filter(
    (a) => a.roomId === room.id && a.status !== 'cancelled',
  );
  const occupant = roomAppointments.find(
    (a) => new Date(a.startsAt) <= now && now < new Date(a.endsAt),
  );
  const upcoming = roomAppointments.find((a) => new Date(a.startsAt) > now);

  return (
    <View style={[styles.roomCard, occupant ? styles.roomBusy : styles.roomFree]}>
      <Text style={styles.roomLabel}>
        K{room.floorNo}·S{room.roomNo}
      </Text>
      <Text
        style={[styles.roomState, occupant ? styles.roomStateBusy : undefined]}
        numberOfLines={1}
      >
        {occupant
          ? occupant.patientName
          : upcoming
            ? `Boş · ${formatTime(upcoming.startsAt)}`
            : 'Boş'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  headerText: { flexShrink: 1, gap: 2 },
  greeting: { ...typography.h1, color: colors.text },
  clinic: { ...typography.caption, color: colors.textMuted },

  liveHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  liveNow: { ...typography.label, color: colors.primary, letterSpacing: 0.5 },
  link: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  liveCount: { ...typography.h3, color: colors.text },
  liveDetail: { ...typography.caption, color: colors.textMuted, marginTop: spacing.xs },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  action: {
    flexGrow: 1,
    flexBasis: '30%',
    minHeight: 72,
    justifyContent: 'center',
    padding: spacing.md,
  },
  actionLabel: { ...typography.bodyStrong, color: colors.text },
  actionBadge: { marginTop: spacing.xs },

  sectionTitle: { ...typography.h2, color: colors.text },
  floor: { gap: spacing.sm },
  floorName: { ...typography.caption, color: colors.textMuted },
  roomRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  roomCard: {
    flexGrow: 1,
    flexBasis: '30%',
    minHeight: 60,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: spacing.xs,
    justifyContent: 'center',
  },
  roomBusy: { backgroundColor: colors.primarySoft },
  roomFree: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  roomLabel: { ...typography.label, color: colors.primary },
  roomState: { ...typography.caption, color: colors.textMuted },
  roomStateBusy: { color: colors.text, fontWeight: '500' },
});
