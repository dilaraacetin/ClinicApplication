import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { tr } from 'date-fns/locale';
import {
  AdminOnly,
  Badge,
  Button,
  Card,
  ErrorState,
  Icon,
  Screen,
  SkeletonList,
} from '@/components';
import type { IconName } from '@/components/icon';
import { liveStatus, useDayAppointments, type Appointment } from '@/features/appointments/api';
import { useAppointmentsRealtime } from '@/features/appointments/use-realtime';
import { useSession } from '@/features/auth/session';
import { useClinic, useRooms, groupByFloor, type Floor, type Room } from '@/features/clinic/api';
import { useDaySummary } from '@/features/dashboard/api';
import { SessionPickerSheet } from '@/features/notes/session-picker-sheet';
import { NotificationBell } from '@/features/notifications/notification-bell';
import { NotificationPermissionPrompt } from '@/features/notifications/permission-prompt';
import { usePendingOvertimeCount } from '@/features/team/api';
import { formatTime } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

export default function PanelScreen() {
  const router = useRouter();
  const { profile, role } = useSession();
  const today = useMemo(() => new Date(), []);
  const [pickingSession, setPickingSession] = useState(false);

  const appointments = useDayAppointments(today);
  const summary = useDaySummary(today);
  const rooms = useRooms();
  const clinic = useClinic();
  // Admin-only figure; RLS returns 0 rows for everyone else.
  const pendingOvertime = usePendingOvertimeCount();
  // The live status card is only "live" if it hears about new bookings.
  useAppointmentsRealtime();

  if (appointments.isError) {
    return (
      <Screen safeAreaBottom={false}>
        <ErrorState onRetry={() => void appointments.refetch()} />
      </Screen>
    );
  }

  const list = appointments.data ?? [];
  const { current, next, inProgressCount } = liveStatus(list);

  // The bell now counts unread notifications and nothing else. What it used to
  // mark — pending payments and unapproved overtime — is already badged on the
  // "Ödeme al" and "Ekip & mesai" tiles below, and two differently-defined
  // signals in one glyph told nobody anything.

  return (
    <Screen safeAreaBottom={false}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.logo}>
          <Icon name="leaf" size={22} color={colors.onAccent} />
        </View>

        <View style={styles.headerText}>
          <Text style={styles.clinicLine} numberOfLines={1}>
            {clinic.data?.name ?? 'Klinik'} · {format(today, 'EEE, d MMMM', { locale: tr })}
          </Text>
          {/*
            The role badge used to sit beside this line and there was never
            room for both. Measured against the system font: the text block
            between the logo and the bell is 246pt on an iPhone 14 and 231pt on
            an SE, while "Hoş geldin, Selma" at 24pt plus a "Yönetici" badge
            needs 274pt — so the name was cut off for every member of staff,
            not just the long names.

            The badge is gone rather than moved. The top line is already at
            capacity (the clinic name alone is 226pt at 11pt), and the same
            badge is on the profile card in Ayarlar, so the dashboard copy was
            telling people their own role twice.
          */}
          <Text style={styles.greeting} numberOfLines={1}>
            Hoş geldin, {profile?.full_name?.split(' ')[0] ?? '—'}
          </Text>
        </View>

        <NotificationBell />
      </View>

      {/* Live status */}
      <Card tone="primary">
        <View style={styles.liveTop}>
          <View style={styles.liveDot} />
          <Text style={styles.liveNow}>ŞU AN · {formatTime(today)}</Text>
        </View>

        {appointments.isPending ? (
          <SkeletonList rows={1} rowHeight={44} />
        ) : (
          <View style={styles.liveBody}>
            <View style={styles.liveText}>
              <Text style={styles.liveCount}>
                {inProgressCount > 0
                  ? `${inProgressCount} seans devam ediyor`
                  : 'Şu an devam eden seans yok'}
              </Text>
              <View style={styles.liveNextRow}>
                <Text style={styles.liveDetail} numberOfLines={1}>
                  {next
                    ? `Sonraki: ${formatTime(next.startsAt)} · ${next.patientName}`
                    : current[0]
                      ? `Şu an: ${current[0].patientName}`
                      : 'Bugün başka randevu yok'}
                </Text>
                {(next ?? current[0]) ? (
                  <Text style={styles.liveRoom}>{(next ?? current[0])!.roomLabel}</Text>
                ) : null}
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/day-summary')}
              hitSlop={8}
            >
              <Text style={styles.link}>Günün özeti ›</Text>
            </Pressable>
          </View>
        )}
      </Card>

      {/* The one coral CTA on this screen */}
      <Button label="+  Yeni randevu" onPress={() => router.push('/appointment/new')} fullWidth />

      {/* Actions */}
      <Text style={styles.sectionTitle}>İşlemler</Text>
      <View style={styles.grid}>
        <Action icon="panel" label="Günün özeti" onPress={() => router.push('/day-summary')} />
        <Action icon="calendar" label="Takvim" onPress={() => router.push('/(tabs)/calendar')} />
        <Action icon="patients" label="Hastalar" onPress={() => router.push('/(tabs)/patients')} />

        <AdminOnly fallback={<View style={styles.action} />}>
          <Action
            icon="team"
            label="Ekip & mesai"
            badge={pendingOvertime.data}
            badgeVariant="warning"
            onPress={() => router.push('/team')}
          />
        </AdminOnly>
        <Action
          icon="payment"
          label="Ödeme al"
          badge={summary.data?.pendingPaymentPatients}
          badgeVariant="danger"
          onPress={() => router.push('/(tabs)/patients?filter=debt')}
        />
        <Action
          icon="package"
          label="Paketler"
          badge={summary.data?.endingPackagePatients}
          badgeVariant="warning"
          onPress={() => router.push('/(tabs)/patients?filter=ending')}
        />

        {/* The common case is "I just finished this session, write it up", so
            this jumps straight to the session in progress and falls back to the
            next one; with neither, the calendar is where you pick a session.
            Reception cannot write notes at all (session_notes_insert), so the
            tile is not offered to them rather than failing on save. */}
        {role === 'receptionist' ? (
          <View style={styles.action} />
        ) : (
          <Action
            icon="note"
            label="Seans notu"
            onPress={() => {
              // A therapist only ever sees their own appointments and cannot be
              // double-booked, so this branch is the admin's clinic-wide view.
              if (current.length > 1) {
                setPickingSession(true);
                return;
              }
              const target = current[0] ?? next;
              router.push(target ? `/session-note/${target.id}` : '/(tabs)/calendar');
            }}
          />
        )}
        <Action
          icon="userPlus"
          label="Yeni hasta"
          onPress={() => router.push('/(tabs)/patients?new=1')}
        />
        <AdminOnly fallback={<View style={styles.action} />}>
          <Action icon="reports" label="Raporlar" onPress={() => router.push('/reports')} />
        </AdminOnly>
      </View>

      {/* Room occupancy per floor */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Salon durumu</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/(tabs)/calendar')}
          hitSlop={8}
        >
          <Text style={styles.link}>Takvimde gör</Text>
        </Pressable>
      </View>

      {rooms.isPending ? (
        <SkeletonList rows={1} rowHeight={140} />
      ) : (
        <Card style={styles.floorCard}>
          {groupByFloor(rooms.data ?? []).map((floor) => (
            <FloorRow key={floor.id} floor={floor} appointments={list} />
          ))}
        </Card>
      )}

      <SessionPickerSheet
        visible={pickingSession}
        onClose={() => setPickingSession(false)}
        sessions={current}
      />
      <NotificationPermissionPrompt />
    </Screen>
  );
}

function Action({
  icon,
  label,
  onPress,
  badge,
  badgeVariant = 'neutral',
}: Readonly<{
  icon: IconName;
  label: string;
  onPress: () => void;
  badge?: number;
  badgeVariant?: 'neutral' | 'danger' | 'warning';
}>) {
  return (
    <Card onPress={onPress} accessibilityLabel={label} style={styles.action}>
      <View style={styles.actionIcon}>
        <Icon name={icon} size={20} color={colors.primary} />
      </View>
      <Text style={styles.actionLabel} numberOfLines={2}>
        {label}
      </Text>
      {badge && badge > 0 ? (
        <Badge label={String(badge)} variant={badgeVariant} style={styles.actionBadge} />
      ) : null}
    </Card>
  );
}

/** One floor per row: its name on the left, its rooms alongside. */
function FloorRow({
  floor,
  appointments,
}: Readonly<{ floor: Floor; appointments: Appointment[] }>) {
  return (
    <View style={styles.floorRow}>
      <Text style={styles.floorName}>{floor.name}</Text>
      <View style={styles.roomRow}>
        {floor.rooms.map((room) => (
          <RoomStatus key={room.id} room={room} appointments={appointments} />
        ))}
      </View>
    </View>
  );
}

/** Occupied rooms show the patient; free rooms show when they fill up next. */
function RoomStatus({ room, appointments }: Readonly<{ room: Room; appointments: Appointment[] }>) {
  const now = new Date();
  const roomAppointments = appointments.filter(
    (a) => a.roomId === room.id && a.status !== 'cancelled',
  );
  const occupant = roomAppointments.find(
    (a) => new Date(a.startsAt) <= now && now < new Date(a.endsAt),
  );
  const upcoming = roomAppointments.find((a) => new Date(a.startsAt) > now);

  // "Ayşe Y." — the surname is initialised so a room card fits one line.
  const shortName = occupant ? shorten(occupant.patientName) : null;

  return (
    <View style={[styles.roomCard, occupant ? styles.roomBusy : styles.roomFree]}>
      <Text style={[styles.roomLabel, !occupant && styles.roomLabelFree]}>
        K{room.floorNo}·S{room.roomNo}
      </Text>
      <Text
        style={[styles.roomState, occupant ? styles.roomStateBusy : undefined]}
        numberOfLines={1}
      >
        {shortName ?? (upcoming ? `Boş · ${formatTime(upcoming.startsAt)}` : 'Boş')}
      </Text>
    </View>
  );
}

function shorten(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return fullName;
  return `${parts[0]} ${parts[parts.length - 1]?.[0] ?? ''}.`;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  logo: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1, gap: 2 },
  clinicLine: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  /*
   * 20pt rather than the token's 24pt, and the difference is not taste.
   *
   * "Hoş geldin, " is boilerplate that costs ~140pt at 24pt, leaving too
   * little of the 231-246pt line for the name itself: measured against the
   * system font, "Hoş geldin, Abdülkerim" needs 267pt at 24pt and 222pt at
   * 20pt. Removing the badge alone was not enough — a long first name still
   * overflowed. At 20pt every name fits on every size of phone, and the line
   * stays clearly larger than h2 (18pt), so the heading keeps its place in
   * the hierarchy.
   *
   * flexShrink stays, so an unusually long name ellipsizes instead of pushing
   * the bell off the screen.
   */
  greeting: {
    ...typography.h1,
    fontSize: 20,
    lineHeight: 26,
    color: colors.text,
    flexShrink: 1,
  },
  bell: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellDot: {
    position: 'absolute',
    top: 11,
    right: 12,
    width: 8,
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  bellBadge: {
    position: 'absolute',
    top: 6,
    right: 5,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.bg,
  },
  bellBadgeLabel: { ...typography.label, color: colors.onAccent, fontSize: 10, lineHeight: 13 },

  liveTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  liveDot: { width: 7, height: 7, borderRadius: radius.pill, backgroundColor: colors.primary },
  liveNow: { ...typography.label, color: colors.primary, letterSpacing: 0.5 },
  liveBody: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  liveText: { flex: 1, gap: spacing.xs },
  liveCount: { ...typography.h2, color: colors.text },
  liveNextRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  liveDetail: { ...typography.caption, color: colors.textMuted, flexShrink: 1 },
  liveRoom: {
    ...typography.label,
    color: colors.primary,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  link: { ...typography.caption, color: colors.primary, fontWeight: '600' },

  sectionTitle: { ...typography.h2, color: colors.text },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  action: {
    flexGrow: 1,
    flexBasis: '30%',
    minHeight: 96,
    padding: spacing.md,
    gap: spacing.sm,
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { ...typography.bodyStrong, color: colors.text },
  actionBadge: { position: 'absolute', top: spacing.md, right: spacing.md },

  floorCard: { padding: spacing.md, gap: spacing.sm },
  floorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  floorName: { ...typography.caption, color: colors.textMuted, width: 44 },
  roomRow: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  roomCard: {
    flexGrow: 1,
    flexBasis: '28%',
    minHeight: 56,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: 2,
    justifyContent: 'center',
  },
  roomBusy: { backgroundColor: colors.primarySoft },
  roomFree: { backgroundColor: colors.neutralSoft },
  roomLabel: { ...typography.label, color: colors.primary },
  roomLabelFree: { color: colors.text },
  roomState: { ...typography.caption, color: colors.textMuted },
  roomStateBusy: { color: colors.primary, fontWeight: '500' },
});
