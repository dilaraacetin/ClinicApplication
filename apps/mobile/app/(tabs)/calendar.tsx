import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { addMonths, format } from 'date-fns';
import { tr } from 'date-fns/locale';
import { Badge, ErrorState, Screen, SkeletonList } from '@/components';
import { AppointmentSheet } from '@/features/appointments/appointment-sheet';
import { useDayAppointments, type Appointment } from '@/features/appointments/api';
import { useAppointmentsRealtime } from '@/features/appointments/use-realtime';
import { groupByFloor, useRooms, type Room } from '@/features/clinic/api';
import { isSameDay, minutesSinceMidnight, toDateKey, weekDays } from '@/lib/dates';
import { formatTime } from '@/lib/format';
import { pastelFor } from '@/lib/palette';
import { colors, radius, spacing, tabBarHeight, typography } from '@/lib/theme';

/** Grid geometry: 30-minute rows between 08:00 and 21:00. */
const START_HOUR = 8;
const END_HOUR = 21;
const SLOT_MINUTES = 30;
const SLOT_HEIGHT = 46;
const COLUMN_WIDTH = 150;
const GUTTER_WIDTH = 48;

const TOTAL_SLOTS = ((END_HOUR - START_HOUR) * 60) / SLOT_MINUTES;

function offsetFor(value: string | Date): number {
  const minutes = minutesSinceMidnight(value) - START_HOUR * 60;
  return (minutes / SLOT_MINUTES) * SLOT_HEIGHT;
}

export default function CalendarScreen() {
  const router = useRouter();
  const [selected, setSelected] = useState(() => new Date());
  const [floorId, setFloorId] = useState<string | null>(null);
  const [openAppointment, setOpenAppointment] = useState<Appointment | null>(null);

  const rooms = useRooms();
  const appointments = useDayAppointments(selected);
  // Two people book into the same clinic at once; the grid has to keep up.
  useAppointmentsRealtime();

  const floors = useMemo(() => groupByFloor(rooms.data ?? []), [rooms.data]);
  const visibleRooms = useMemo(
    () => (rooms.data ?? []).filter((room) => !floorId || room.floorId === floorId),
    [rooms.data, floorId],
  );

  const therapists = useMemo(() => {
    const map = new Map<string, string>();
    for (const appointment of appointments.data ?? []) {
      map.set(appointment.therapistId, appointment.therapistName);
    }
    return [...map.entries()];
  }, [appointments.data]);

  const showsNowLine = isSameDay(selected, new Date());

  return (
    <Screen scroll={false} bottomInset={tabBarHeight} contentStyle={styles.screen}>
      {/* Title row */}
      <View style={styles.headerRow}>
        <Text style={styles.title}>Takvim</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => setSelected(new Date())}
          hitSlop={8}
          style={styles.todayButton}
        >
          <Text style={styles.todayLabel}>Bugün</Text>
        </Pressable>
      </View>

      {/* Month navigator */}
      <View style={styles.monthRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Önceki ay"
          hitSlop={8}
          onPress={() => setSelected(addMonths(selected, -1))}
        >
          <Text style={styles.monthArrow}>‹</Text>
        </Pressable>
        <Text style={styles.monthLabel}>{format(selected, 'LLLL yyyy', { locale: tr })}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sonraki ay"
          hitSlop={8}
          onPress={() => setSelected(addMonths(selected, 1))}
        >
          <Text style={styles.monthArrow}>›</Text>
        </Pressable>
      </View>

      {/* Day picker */}
      <View style={styles.dayRow}>
        {weekDays(selected).map((day) => {
          const active = isSameDay(day, selected);
          return (
            <Pressable
              key={toDateKey(day)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setSelected(day)}
              style={[styles.day, active && styles.dayActive]}
            >
              <Text style={[styles.dayName, active && styles.dayTextActive]}>
                {format(day, 'EEEEEE', { locale: tr })}
              </Text>
              <Text style={[styles.dayNumber, active && styles.dayTextActive]}>
                {format(day, 'd')}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Floor filter */}
      <View style={styles.segmented}>
        <Segment
          label="Tümü"
          detail={`${rooms.data?.length ?? 0} salon`}
          active={floorId === null}
          onPress={() => setFloorId(null)}
        />
        {floors.map((floor) => (
          <Segment
            key={floor.id}
            label={floor.name}
            detail={`${floor.rooms.length} salon`}
            active={floorId === floor.id}
            onPress={() => setFloorId(floor.id)}
          />
        ))}
      </View>

      {/* Therapist legend */}
      {therapists.length > 0 ? (
        <View style={styles.legend}>
          {therapists.map(([id, name]) => (
            <View key={id} style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: pastelFor(name).fg }]} />
              <Text style={styles.legendName}>{name}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* Grid */}
      {rooms.isPending || appointments.isPending ? (
        <SkeletonList rows={5} />
      ) : appointments.isError ? (
        <ErrorState onRetry={() => void appointments.refetch()} />
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.grid}>
              {/* Hour gutter */}
              <View style={styles.gutter}>
                <View style={styles.columnHeaderSpacer} />
                {Array.from({ length: TOTAL_SLOTS }, (_, i) => {
                  const minutes = START_HOUR * 60 + i * SLOT_MINUTES;
                  const onTheHour = minutes % 60 === 0;
                  return (
                    <View key={i} style={styles.gutterSlot}>
                      {onTheHour ? (
                        <Text style={styles.gutterLabel}>
                          {String(Math.floor(minutes / 60)).padStart(2, '0')}:00
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              {visibleRooms.map((room) => (
                <RoomColumn
                  key={room.id}
                  room={room}
                  appointments={(appointments.data ?? []).filter((a) => a.roomId === room.id)}
                  onSelect={setOpenAppointment}
                  onEmptySlot={(minutes) =>
                    router.push(
                      `/appointment/new?roomId=${room.id}&date=${toDateKey(selected)}&minutes=${minutes}`,
                    )
                  }
                />
              ))}

              {/* Now line, drawn over every column */}
              {showsNowLine ? <NowLine columnCount={visibleRooms.length} /> : null}
            </View>
          </ScrollView>
        </ScrollView>
      )}

      <AppointmentSheet appointment={openAppointment} onClose={() => setOpenAppointment(null)} />
    </Screen>
  );
}

function Segment({
  label,
  detail,
  active,
  onPress,
}: Readonly<{ label: string; detail: string; active: boolean; onPress: () => void }>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${label}, ${detail}`}
      onPress={onPress}
      style={[styles.segment, active && styles.segmentActive]}
    >
      <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.segmentDetail} numberOfLines={1}>
        {detail}
      </Text>
    </Pressable>
  );
}

function RoomColumn({
  room,
  appointments,
  onSelect,
  onEmptySlot,
}: {
  room: Room;
  appointments: Appointment[];
  onSelect: (appointment: Appointment) => void;
  onEmptySlot: (minutesSinceMidnight: number) => void;
}) {
  const booked = appointments.filter((a) => a.status !== 'cancelled');
  const sessionCount = booked.length;

  function isSlotFree(minutes: number): boolean {
    const slotStart = minutes;
    const slotEnd = minutes + SLOT_MINUTES;
    return !booked.some((a) => {
      const start = minutesSinceMidnight(a.startsAt);
      const end = minutesSinceMidnight(a.endsAt);
      return start < slotEnd && slotStart < end;
    });
  }

  return (
    <View style={styles.column}>
      <View style={styles.columnHeader}>
        <Text style={styles.columnLabel}>
          K{room.floorNo}·S{room.roomNo}
        </Text>
        <Text style={styles.columnCount}>{sessionCount} seans</Text>
      </View>

      <View style={styles.columnBody}>
        {/* Empty slots sit underneath and stay tappable where nothing covers them */}
        {Array.from({ length: TOTAL_SLOTS }, (_, i) => {
          const minutes = START_HOUR * 60 + i * SLOT_MINUTES;
          if (!isSlotFree(minutes)) {
            return <View key={i} style={styles.slot} />;
          }
          return (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityLabel={`${room.label} boş slot`}
              onPress={() => onEmptySlot(minutes)}
              style={[styles.slot, styles.slotFree]}
            >
              <Text style={styles.slotFreeLabel}>+ Boş</Text>
            </Pressable>
          );
        })}

        {appointments.map((appointment) => (
          <AppointmentBlock key={appointment.id} appointment={appointment} onPress={onSelect} />
        ))}
      </View>
    </View>
  );
}

function AppointmentBlock({
  appointment,
  onPress,
}: {
  appointment: Appointment;
  onPress: (appointment: Appointment) => void;
}) {
  const tone = pastelFor(appointment.therapistName);
  const top = offsetFor(appointment.startsAt);
  const height = Math.max(offsetFor(appointment.endsAt) - top, SLOT_HEIGHT - 4);
  const cancelled = appointment.status === 'cancelled';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${formatTime(appointment.startsAt)} ${appointment.patientName}`}
      onPress={() => onPress(appointment)}
      style={[
        styles.block,
        { top: top + 2, height: height - 4 },
        cancelled ? styles.blockCancelled : { backgroundColor: tone.bg, borderColor: tone.fg },
      ]}
    >
      <Text style={styles.blockTime}>{formatTime(appointment.startsAt)}</Text>
      <Text style={[styles.blockName, cancelled && styles.blockNameCancelled]} numberOfLines={1}>
        {appointment.patientName}
      </Text>
      {cancelled ? (
        <Badge label="İPTAL" variant="danger" />
      ) : (
        <View style={styles.blockTherapist}>
          <View style={[styles.legendDot, { backgroundColor: tone.fg }]} />
          <Text style={styles.blockTherapistName} numberOfLines={1}>
            {appointment.therapistName}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

function NowLine({ columnCount }: { columnCount: number }) {
  const now = new Date();
  const minutes = minutesSinceMidnight(now);
  if (minutes < START_HOUR * 60 || minutes > END_HOUR * 60) return null;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.nowLine,
        {
          top: offsetFor(now) + styles.columnHeader.height,
          width: GUTTER_WIDTH + columnCount * COLUMN_WIDTH,
        },
      ]}
    >
      <Text style={styles.nowLabel}>{formatTime(now)}</Text>
      <View style={styles.nowRule} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: spacing.lg, gap: spacing.md },

  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { ...typography.h1, color: colors.text },
  todayButton: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  todayLabel: { ...typography.label, color: colors.primary },

  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xl,
  },
  monthArrow: { fontSize: 24, lineHeight: 28, color: colors.textMuted },
  monthLabel: { ...typography.bodyStrong, color: colors.text, minWidth: 140, textAlign: 'center' },

  dayRow: { flexDirection: 'row', gap: spacing.xs },
  day: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    gap: 2,
  },
  dayActive: { backgroundColor: colors.primary },
  dayName: { ...typography.label, color: colors.textMuted },
  dayNumber: { ...typography.bodyStrong, color: colors.text },
  dayTextActive: { color: colors.onAccent },

  segmented: {
    flexDirection: 'row',
    gap: spacing.xs,
    backgroundColor: colors.neutralSoft,
    borderRadius: radius.md,
    padding: spacing.xs,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  segmentActive: { backgroundColor: colors.surface },
  segmentLabel: { ...typography.bodyStrong, color: colors.textMuted },
  segmentLabelActive: { color: colors.text },
  segmentDetail: { ...typography.label, color: colors.textMuted, fontWeight: '400' },

  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  legendDot: { width: 8, height: 8, borderRadius: radius.pill },
  legendName: { ...typography.caption, color: colors.textMuted },

  grid: { flexDirection: 'row' },
  gutter: { width: GUTTER_WIDTH },
  gutterSlot: { height: SLOT_HEIGHT, justifyContent: 'flex-start' },
  gutterLabel: { ...typography.label, color: colors.textMuted, marginTop: -6 },
  columnHeaderSpacer: { height: 44 },

  column: { width: COLUMN_WIDTH, paddingRight: spacing.xs },
  columnHeader: {
    height: 44,
    justifyContent: 'center',
    gap: 2,
  },
  columnLabel: { ...typography.label, color: colors.primary },
  columnCount: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  columnBody: { position: 'relative' },
  slot: {
    height: SLOT_HEIGHT,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  slotFree: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotFreeLabel: { ...typography.label, color: colors.textMuted, fontWeight: '400' },

  block: {
    position: 'absolute',
    left: 0,
    right: spacing.xs,
    borderRadius: radius.md,
    borderLeftWidth: 3,
    padding: spacing.sm,
    gap: 2,
    overflow: 'hidden',
  },
  blockCancelled: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.danger,
  },
  blockTime: { ...typography.label, color: colors.text },
  blockName: { ...typography.caption, color: colors.text, fontWeight: '600' },
  blockNameCancelled: { textDecorationLine: 'line-through', color: colors.danger },
  blockTherapist: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  blockTherapistName: {
    ...typography.label,
    color: colors.textMuted,
    fontWeight: '400',
    flexShrink: 1,
  },

  nowLine: {
    position: 'absolute',
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  nowLabel: {
    ...typography.label,
    color: colors.onAccent,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  nowRule: { flex: 1, height: 2, backgroundColor: colors.primary, borderRadius: radius.pill },
});
