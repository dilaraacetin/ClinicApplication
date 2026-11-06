import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { addDays } from 'date-fns';
import { Badge, Button, Card, Screen, SkeletonList } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import {
  AppointmentConflictError,
  useCreateAppointment,
  useCreateAppointmentSeries,
} from '@/features/appointments/api';
import { useSession } from '@/features/auth/session';
import { useRooms } from '@/features/clinic/api';
import { usePatients, useTherapists } from '@/features/patients/api';
import { TextField } from '@/components/text-field';
import { fromDateKey, toDateKey, weekDays } from '@/lib/dates';
import { formatDateShort, formatDuration } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';
import { useDebounced } from '@/lib/use-debounced';

/** The clinic books on the half hour, 08:00 to 21:00. */
const SLOT_MINUTES = 30;
const DAY_START = 8 * 60;
const DAY_END = 21 * 60;
/** Used when a new start time has to propose an end. */
const DEFAULT_DURATION = 60;
/** 0 = Sunday, matching Postgres `extract(dow)`. Displayed Monday-first. */
const WEEKDAY_OPTIONS = [
  { value: 1, label: 'Pzt' },
  { value: 2, label: 'Sal' },
  { value: 3, label: 'Çar' },
  { value: 4, label: 'Per' },
  { value: 5, label: 'Cum' },
  { value: 6, label: 'Cmt' },
  { value: 0, label: 'Paz' },
];

export default function NewAppointmentScreen() {
  const router = useRouter();
  const { profile } = useSession();
  // The calendar's "+ Boş" slot pre-fills room, date and time.
  const params = useLocalSearchParams<{ roomId?: string; date?: string; minutes?: string }>();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search);
  const patients = usePatients(debouncedSearch);
  const therapists = useTherapists();
  const rooms = useRooms();

  const [patientId, setPatientId] = useState<string | null>(null);
  const [therapistId, setTherapistId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string | null>(params.roomId ?? null);
  const [date, setDate] = useState<Date>(() =>
    params.date ? fromDateKey(params.date) : new Date(),
  );
  const [startMinutes, setStartMinutes] = useState<number>(() =>
    params.minutes ? Number(params.minutes) : 10 * 60,
  );
  const [endMinutes, setEndMinutes] = useState<number>(
    () => (params.minutes ? Number(params.minutes) : 10 * 60) + DEFAULT_DURATION,
  );
  /** Which end of the range the slot list is currently setting. */
  const [editing, setEditing] = useState<'start' | 'end'>('start');
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [occurrences, setOccurrences] = useState('1');

  const createOne = useCreateAppointment();
  const createSeries = useCreateAppointmentSeries();
  const [skipped, setSkipped] = useState<string[] | null>(null);

  const selectedPatient = useMemo(
    () => (patients.data?.patients ?? []).find((patient) => patient.id === patientId) ?? null,
    [patients.data, patientId],
  );

  const timeSlots = useMemo(
    () =>
      Array.from(
        { length: (DAY_END - DAY_START) / SLOT_MINUTES + 1 },
        (_, i) => DAY_START + i * SLOT_MINUTES,
      ),
    [],
  );

  const duration = endMinutes - startMinutes;

  /**
   * Picking a start also picks an end: the appointment keeps the length it
   * already had, so choosing a time is one tap rather than two.
   */
  function selectStart(slot: number) {
    setStartMinutes(slot);
    const kept = Math.max(duration, SLOT_MINUTES);
    setEndMinutes(Math.min(slot + kept, DAY_END));
    // The end is usually right; offer it for adjustment rather than forcing it.
    setEditing('end');
  }

  function selectEnd(slot: number) {
    if (slot <= startMinutes) return;
    setEndMinutes(slot);
  }

  const repeatCount = Math.max(1, Math.min(Number(occurrences) || 1, 52));
  const isRepeating = weekdays.length > 0 && repeatCount > 1;
  const canSubmit = Boolean(patientId && therapistId && roomId && profile && duration > 0);
  const isPending = createOne.isPending || createSeries.isPending;

  const conflictMessage =
    createOne.error instanceof AppointmentConflictError ? createOne.error.message : null;

  function startDateTime(): Date {
    const value = new Date(date);
    value.setHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);
    return value;
  }

  function submit() {
    if (!canSubmit || !profile || !patientId || !therapistId || !roomId) return;
    setSkipped(null);

    if (isRepeating) {
      createSeries.mutate(
        {
          patientId,
          therapistId,
          roomId,
          startDate: toDateKey(date),
          time: formatSlot(startMinutes),
          durationMinutes: duration,
          weekdays,
          occurrences: repeatCount,
        },
        {
          onSuccess: (slots) => {
            const clashes = slots.filter((slot) => !slot.created);
            if (clashes.length === 0) {
              router.back();
              return;
            }
            // Part of the series was created; tell the user which dates were skipped.
            setSkipped(clashes.map((slot) => formatDateShort(slot.startsAt)));
          },
        },
      );
      return;
    }

    createOne.mutate(
      {
        clinicId: profile.clinic_id,
        patientId,
        therapistId,
        roomId,
        startsAt: startDateTime(),
        durationMinutes: duration,
        createdBy: profile.id,
      },
      { onSuccess: () => router.back() },
    );
  }

  return (
    <Screen>
      <ScreenHeader title="Yeni randevu" />

      {/* Patient */}
      <Card>
        <Text style={styles.label}>Hasta</Text>
        <TextField
          value={search}
          onChangeText={setSearch}
          placeholder="Ad, telefon veya tanı ile ara"
          autoCapitalize="none"
          autoCorrect={false}
          containerStyle={styles.searchField}
        />

        {patients.isPending ? (
          <SkeletonList rows={2} rowHeight={40} />
        ) : (
          <View style={styles.options}>
            {(patients.data?.patients ?? []).slice(0, 8).map((patient) => {
              const selected = patientId === patient.id;
              return (
                <Pressable
                  key={patient.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setPatientId(patient.id)}
                  style={[styles.option, selected && styles.optionSelected]}
                >
                  <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                    {patient.fullName}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {selectedPatient ? <PackageNotice patient={selectedPatient} /> : null}
      </Card>

      {/* Therapist */}
      <Card>
        <Text style={styles.label}>Terapist</Text>
        <View style={styles.options}>
          {(therapists.data ?? []).map((therapist) => {
            const selected = therapistId === therapist.id;
            return (
              <Pressable
                key={therapist.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setTherapistId(therapist.id)}
                style={[styles.option, selected && styles.optionSelected]}
              >
                <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                  {therapist.full_name}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/* Room */}
      <Card>
        <Text style={styles.label}>Salon</Text>
        <View style={styles.options}>
          {(rooms.data ?? []).map((room) => {
            const selected = roomId === room.id;
            return (
              <Pressable
                key={room.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setRoomId(room.id)}
                style={[styles.option, selected && styles.optionSelected]}
              >
                <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                  {room.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/* Date and time */}
      <Card>
        <Text style={styles.label}>Tarih</Text>
        <View style={styles.dayRow}>
          {weekDays(date).map((day) => {
            const selected = toDateKey(day) === toDateKey(date);
            return (
              <Pressable
                key={toDateKey(day)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setDate(day)}
                style={[styles.day, selected && styles.daySelected]}
              >
                <Text style={[styles.dayLabel, selected && styles.dayLabelSelected]}>
                  {formatDateShort(day)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => setDate(addDays(date, 7))}
          style={styles.nextWeek}
        >
          <Text style={styles.nextWeekLabel}>Sonraki hafta ›</Text>
        </Pressable>

        <Text style={[styles.label, styles.labelSpaced]}>Saat aralığı</Text>

        {/* The range reads as one sentence: start → end, with its length. */}
        <View style={styles.rangeRow}>
          <RangeField
            caption="Başlangıç"
            value={formatSlot(startMinutes)}
            active={editing === 'start'}
            onPress={() => setEditing('start')}
          />
          <Text style={styles.rangeArrow}>→</Text>
          <RangeField
            caption="Bitiş"
            value={formatSlot(endMinutes)}
            active={editing === 'end'}
            onPress={() => setEditing('end')}
          />
        </View>
        <Text style={styles.rangeDuration}>{formatDuration(duration)}</Text>

        <View style={styles.options}>
          {timeSlots.map((slot) => {
            const isStart = editing === 'start';
            const selected = isStart ? startMinutes === slot : endMinutes === slot;
            // An end before the start is not a range; those slots stay out.
            const disabled = !isStart && slot <= startMinutes;
            // Everything between the two ends is shown as part of the range.
            const inRange = slot > startMinutes && slot < endMinutes;

            return (
              <Pressable
                key={slot}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                onPress={() => (isStart ? selectStart(slot) : selectEnd(slot))}
                style={[
                  styles.option,
                  inRange && styles.optionInRange,
                  selected && styles.optionSelected,
                  disabled && styles.optionDisabled,
                ]}
              >
                <Text
                  style={[
                    styles.optionLabel,
                    inRange && styles.optionLabelInRange,
                    selected && styles.optionLabelSelected,
                  ]}
                >
                  {formatSlot(slot)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/* Recurrence */}
      <Card>
        <Text style={styles.label}>Tekrar</Text>
        <Text style={styles.hint}>
          Gün seçilmezse yalnızca seçilen tarihe tek randevu oluşturulur.
        </Text>
        <View style={styles.options}>
          {WEEKDAY_OPTIONS.map((option) => {
            const selected = weekdays.includes(option.value);
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() =>
                  setWeekdays((current) =>
                    selected
                      ? current.filter((value) => value !== option.value)
                      : [...current, option.value],
                  )
                }
                style={[styles.option, selected && styles.optionSelected]}
              >
                <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {weekdays.length > 0 ? (
          <TextField
            label="Kaç seans"
            value={occurrences}
            onChangeText={setOccurrences}
            keyboardType="number-pad"
            containerStyle={styles.labelSpaced}
          />
        ) : null}
      </Card>

      {conflictMessage ? <Text style={styles.error}>{conflictMessage}</Text> : null}

      {skipped ? (
        <Card tone="warning">
          <Text style={styles.warningTitle}>Bazı tarihler atlandı</Text>
          <Text style={styles.hint}>
            {skipped.join(', ')} tarihlerinde salon veya terapist doluydu. Diğer randevular
            oluşturuldu.
          </Text>
          <Button
            label="Tamam"
            variant="secondary"
            onPress={() => router.back()}
            style={styles.labelSpaced}
          />
        </Card>
      ) : null}

      {createOne.isError && !conflictMessage ? (
        <Text style={styles.error}>Randevu kaydedilemedi. Tekrar deneyin.</Text>
      ) : null}

      <Button
        label={isRepeating ? `${repeatCount} randevu oluştur` : 'Randevuyu kaydet'}
        onPress={submit}
        disabled={!canSubmit}
        loading={isPending}
        fullWidth
      />
    </Screen>
  );
}

/** One end of the range: a caption, the time, and whether the list is setting it. */
function RangeField({
  caption,
  value,
  active,
  onPress,
}: Readonly<{ caption: string; value: string; active: boolean; onPress: () => void }>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${caption} ${value}`}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.rangeField, active && styles.rangeFieldActive]}
    >
      <Text style={styles.rangeCaption}>{caption}</Text>
      <Text style={[styles.rangeValue, active && styles.rangeValueActive]}>{value}</Text>
    </Pressable>
  );
}

/** `09:30` */
function formatSlot(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** A patient with no sessions left needs a package before the session can be deducted. */
function PackageNotice({
  patient,
}: Readonly<{ patient: { remainingSessions: number; totalSessions: number } }>) {
  if (patient.totalSessions === 0) {
    return (
      <View style={styles.notice}>
        <Badge label="Paketi yok" variant="warning" />
        <Text style={styles.hint}>
          Randevu açılabilir, ancak seans notu kaydedilirken düşülecek paket bulunmaz.
        </Text>
      </View>
    );
  }

  if (patient.remainingSessions === 0) {
    return (
      <View style={styles.notice}>
        <Badge label="Paketi bitti" variant="danger" />
        <Text style={styles.hint}>
          Hasta detayından yeni paket satışı yapılmadan seans paketten düşmez.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.notice}>
      <Badge
        label={`Kalan ${patient.remainingSessions} seans`}
        variant={patient.remainingSessions <= 2 ? 'warning' : 'success'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  label: { ...typography.bodyStrong, color: colors.text },
  labelSpaced: { marginTop: spacing.lg },
  hint: { ...typography.caption, color: colors.textMuted, marginTop: spacing.xs },
  searchField: { marginTop: spacing.sm },

  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  optionInRange: { backgroundColor: colors.primarySoft },
  optionLabelInRange: { color: colors.primary },
  optionDisabled: { opacity: 0.35 },

  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  rangeField: {
    flex: 1,
    gap: 2,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rangeFieldActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  rangeCaption: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  rangeValue: { ...typography.h2, color: colors.text },
  rangeValueActive: { color: colors.primary },
  rangeArrow: { ...typography.h3, color: colors.textMuted },
  rangeDuration: { ...typography.caption, color: colors.textMuted, marginTop: spacing.sm },
  option: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralSoft,
  },
  optionSelected: { backgroundColor: colors.primarySoft },
  optionLabel: { ...typography.caption, color: colors.textMuted },
  optionLabelSelected: { color: colors.primary, fontWeight: '600' },

  dayRow: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm },
  day: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.neutralSoft,
  },
  daySelected: { backgroundColor: colors.primary },
  dayLabel: { ...typography.label, color: colors.textMuted },
  dayLabelSelected: { color: colors.onAccent },
  nextWeek: { alignSelf: 'flex-end', marginTop: spacing.sm },
  nextWeekLabel: { ...typography.caption, color: colors.primary, fontWeight: '600' },

  notice: { marginTop: spacing.md, gap: spacing.xs },
  warningTitle: { ...typography.h3, color: colors.warningText },
  error: { ...typography.caption, color: colors.danger },
});
