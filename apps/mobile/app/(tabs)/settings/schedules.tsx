import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Card, EmptyState, ErrorState, Screen, SkeletonList } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { TextField } from '@/components/text-field';
import { useSession } from '@/features/auth/session';
import { useTherapists } from '@/features/patients/api';
import {
  useDeleteWorkSchedule,
  useSaveWorkSchedule,
  useWorkSchedules,
  type WorkSchedule,
} from '@/features/settings/api';
import { formatDuration } from '@/lib/format';
import { colors, radius, spacing, tabBarHeight, typography } from '@/lib/theme';

/** Monday first for reading; the value is Postgres's `extract(dow)`. */
const WEEKDAYS = [
  { value: 1, label: 'Pazartesi', short: 'Pzt' },
  { value: 2, label: 'Salı', short: 'Sal' },
  { value: 3, label: 'Çarşamba', short: 'Çar' },
  { value: 4, label: 'Perşembe', short: 'Per' },
  { value: 5, label: 'Cuma', short: 'Cum' },
  { value: 6, label: 'Cumartesi', short: 'Cmt' },
  { value: 0, label: 'Pazar', short: 'Paz' },
];

export default function SchedulesScreen() {
  const { isAdmin } = useSession();
  const therapists = useTherapists();
  const schedules = useWorkSchedules();

  const byTherapist = useMemo(() => {
    const map = new Map<string, WorkSchedule[]>();
    for (const schedule of schedules.data ?? []) {
      const list = map.get(schedule.therapistId) ?? [];
      list.push(schedule);
      map.set(schedule.therapistId, list);
    }
    return map;
  }, [schedules.data]);

  if (!isAdmin) {
    return (
      <Screen bottomInset={tabBarHeight}>
        <ScreenHeader title="Çalışma planları" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="Çalışma planlarını yalnızca klinik yöneticisi düzenleyebilir."
        />
      </Screen>
    );
  }

  return (
    <Screen bottomInset={tabBarHeight}>
      <ScreenHeader
        title="Çalışma planları"
        subtitle="Plan bitişinden sonraki seanslar ekstra mesai sayılır"
      />

      {schedules.isPending || therapists.isPending ? (
        <SkeletonList rows={3} rowHeight={160} />
      ) : schedules.isError ? (
        <ErrorState onRetry={() => void schedules.refetch()} />
      ) : (
        (therapists.data ?? []).map((therapist) => (
          <TherapistSchedule
            key={therapist.id}
            therapistId={therapist.id}
            therapistName={therapist.full_name}
            schedules={byTherapist.get(therapist.id) ?? []}
          />
        ))
      )}
    </Screen>
  );
}

function TherapistSchedule({
  therapistId,
  therapistName,
  schedules,
}: Readonly<{ therapistId: string; therapistName: string; schedules: WorkSchedule[] }>) {
  const { profile } = useSession();
  const save = useSaveWorkSchedule();
  const remove = useDeleteWorkSchedule();

  const [editingWeekday, setEditingWeekday] = useState<number | null>(null);
  const [startsAt, setStartsAt] = useState('09:00');
  const [endsAt, setEndsAt] = useState('18:00');

  const weeklyMinutes = schedules.reduce(
    (sum, schedule) => sum + minutesBetween(schedule.startsAt, schedule.endsAt),
    0,
  );

  function openEditor(weekday: number) {
    const existing = schedules.find((schedule) => schedule.weekday === weekday);
    setStartsAt(existing?.startsAt ?? '09:00');
    setEndsAt(existing?.endsAt ?? '18:00');
    setEditingWeekday(weekday);
  }

  const isValid = isTime(startsAt) && isTime(endsAt) && minutesBetween(startsAt, endsAt) > 0;

  return (
    <Card>
      <View style={styles.cardHeader}>
        <Text style={styles.name}>{therapistName}</Text>
        <Text style={styles.meta}>Haftalık {formatDuration(weeklyMinutes)}</Text>
      </View>

      {WEEKDAYS.map((weekday) => {
        const schedule = schedules.find((item) => item.weekday === weekday.value);
        return (
          <Pressable
            key={weekday.value}
            accessibilityRole="button"
            accessibilityLabel={`${therapistName} ${weekday.label}`}
            onPress={() => openEditor(weekday.value)}
            style={styles.dayRow}
          >
            <Text style={styles.dayName}>{weekday.label}</Text>
            <Text style={schedule ? styles.dayHours : styles.dayOff}>
              {schedule ? `${schedule.startsAt} – ${schedule.endsAt}` : 'Çalışmıyor'}
            </Text>
          </Pressable>
        );
      })}

      {editingWeekday !== null ? (
        <View style={styles.editor}>
          <Text style={styles.editorTitle}>
            {WEEKDAYS.find((day) => day.value === editingWeekday)?.label}
          </Text>

          <View style={styles.timeRow}>
            <TextField
              label="Başlangıç"
              value={startsAt}
              onChangeText={setStartsAt}
              placeholder="09:00"
              keyboardType="numbers-and-punctuation"
              containerStyle={styles.timeField}
            />
            <TextField
              label="Bitiş"
              value={endsAt}
              onChangeText={setEndsAt}
              placeholder="18:00"
              keyboardType="numbers-and-punctuation"
              containerStyle={styles.timeField}
            />
          </View>

          {!isValid ? (
            <Text style={styles.error}>Saatleri SS:DD biçiminde girin; bitiş sonrada olmalı.</Text>
          ) : null}

          <View style={styles.editorActions}>
            <Button
              label="Kaydet"
              onPress={() => {
                if (!profile || !isValid) return;
                save.mutate(
                  {
                    clinicId: profile.clinic_id,
                    therapistId,
                    weekday: editingWeekday,
                    startsAt,
                    endsAt,
                  },
                  { onSuccess: () => setEditingWeekday(null) },
                );
              }}
              disabled={!isValid}
              loading={save.isPending}
              style={styles.editorButton}
            />
            {schedules.some((schedule) => schedule.weekday === editingWeekday) ? (
              <Button
                label="Kaldır"
                variant="danger"
                onPress={() => {
                  const existing = schedules.find(
                    (schedule) => schedule.weekday === editingWeekday,
                  );
                  if (!existing) return;
                  remove.mutate(existing.id, { onSuccess: () => setEditingWeekday(null) });
                }}
                loading={remove.isPending}
                style={styles.editorButton}
              />
            ) : null}
            <Button
              label="Vazgeç"
              variant="ghost"
              onPress={() => setEditingWeekday(null)}
              style={styles.editorButton}
            />
          </View>
        </View>
      ) : null}
    </Card>
  );
}

function isTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function minutesBetween(startsAt: string, endsAt: string): number {
  if (!isTime(startsAt) || !isTime(endsAt)) return 0;
  const [sh, sm] = startsAt.split(':').map(Number);
  const [eh, em] = endsAt.split(':').map(Number);
  return (eh ?? 0) * 60 + (em ?? 0) - ((sh ?? 0) * 60 + (sm ?? 0));
}

const styles = StyleSheet.create({
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  name: { ...typography.h3, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },

  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  dayName: { ...typography.body, color: colors.text },
  dayHours: { ...typography.bodyStrong, color: colors.primary },
  dayOff: { ...typography.caption, color: colors.textMuted },

  editor: {
    marginTop: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    gap: spacing.md,
  },
  editorTitle: { ...typography.bodyStrong, color: colors.text },
  timeRow: { flexDirection: 'row', gap: spacing.md },
  timeField: { flex: 1 },
  editorActions: { flexDirection: 'row', gap: spacing.sm },
  editorButton: { flex: 1, paddingHorizontal: spacing.sm },
  error: { ...typography.caption, color: colors.danger },
});
