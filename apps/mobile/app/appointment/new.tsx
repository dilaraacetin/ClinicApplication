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
import { formatDateShort } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';
import { useDebounced } from '@/lib/use-debounced';

const DURATIONS = [30, 45, 60, 90];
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
  const [minutes, setMinutes] = useState<number>(() =>
    params.minutes ? Number(params.minutes) : 10 * 60,
  );
  const [duration, setDuration] = useState(60);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [occurrences, setOccurrences] = useState('1');

  const createOne = useCreateAppointment();
  const createSeries = useCreateAppointmentSeries();
  const [skipped, setSkipped] = useState<string[] | null>(null);

  const selectedPatient = useMemo(
    () => (patients.data ?? []).find((patient) => patient.id === patientId) ?? null,
    [patients.data, patientId],
  );

  const timeSlots = useMemo(() => Array.from({ length: 26 }, (_, i) => 8 * 60 + i * 30), []);

  const repeatCount = Math.max(1, Math.min(Number(occurrences) || 1, 52));
  const isRepeating = weekdays.length > 0 && repeatCount > 1;
  const canSubmit = Boolean(patientId && therapistId && roomId && profile);
  const isPending = createOne.isPending || createSeries.isPending;

  const conflictMessage =
    createOne.error instanceof AppointmentConflictError ? createOne.error.message : null;

  function startDateTime(): Date {
    const value = new Date(date);
    value.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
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
          time: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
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
            {(patients.data ?? []).slice(0, 8).map((patient) => {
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

        <Text style={[styles.label, styles.labelSpaced]}>Saat</Text>
        <View style={styles.options}>
          {timeSlots.map((slot) => {
            const selected = minutes === slot;
            const label = `${String(Math.floor(slot / 60)).padStart(2, '0')}:${String(slot % 60).padStart(2, '0')}`;
            return (
              <Pressable
                key={slot}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setMinutes(slot)}
                style={[styles.option, selected && styles.optionSelected]}
              >
                <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.label, styles.labelSpaced]}>Süre</Text>
        <View style={styles.options}>
          {DURATIONS.map((value) => {
            const selected = duration === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setDuration(value)}
                style={[styles.option, selected && styles.optionSelected]}
              >
                <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                  {value} dk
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
