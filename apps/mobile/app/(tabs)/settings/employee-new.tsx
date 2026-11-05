import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, EmptyState, Icon, Screen } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { TextField } from '@/components/text-field';
import { useSession, type Role } from '@/features/auth/session';
import { useInviteEmployee, type ScheduleRow } from '@/features/team/employees';
import { weekdays } from '@/lib/labels';
import { colors, radius, spacing, typography } from '@/lib/theme';

const ROLES: { key: Role; label: string; description: string }[] = [
  {
    key: 'therapist',
    label: 'Terapist',
    description: 'Yalnızca kendi programını ve hastalarını görür.',
  },
  {
    key: 'receptionist',
    label: 'Resepsiyonist',
    description: 'Randevu, hasta kaydı ve ödeme işlemlerini yapar.',
  },
  {
    key: 'admin',
    label: 'Yönetici',
    description: 'Tüm ekip, mesai ve klinik ayarlarına erişir.',
  },
];

type DayState = { enabled: boolean; startsAt: string; endsAt: string };

const DEFAULT_DAY: DayState = { enabled: false, startsAt: '09:00', endsAt: '18:00' };

/** `09:00`–`18:00` in minutes, for the weekly total. Invalid input counts as 0. */
function durationMinutes(day: DayState): number {
  const [startHour, startMinute] = day.startsAt.split(':').map(Number);
  const [endHour, endMinute] = day.endsAt.split(':').map(Number);
  if ([startHour, startMinute, endHour, endMinute].some((part) => !Number.isFinite(part))) {
    return 0;
  }
  return Math.max(0, endHour! * 60 + endMinute! - (startHour! * 60 + startMinute!));
}

function formatHours(minutes: number): string {
  const hours = minutes / 60;
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(hours);
}

/** Employee invitation form (docs/04 § 3.2). */
export default function NewEmployeeScreen() {
  const router = useRouter();
  const { isAdmin } = useSession();
  const invite = useInviteEmployee();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('therapist');
  const [title, setTitle] = useState('');
  const [employmentType, setEmploymentType] = useState<'full_time' | 'part_time'>('full_time');
  const [days, setDays] = useState<Record<number, DayState>>(() =>
    Object.fromEntries(weekdays.map((day) => [day.value, { ...DEFAULT_DAY }])),
  );

  if (!isAdmin) {
    return (
      <Screen safeAreaBottom={false}>
        <ScreenHeader title="Yeni çalışan" variant="close" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="Ekibe yalnızca klinik yöneticisi çalışan ekleyebilir."
        />
      </Screen>
    );
  }

  function setDay(weekday: number, patch: Partial<DayState>) {
    setDays((previous) => ({
      ...previous,
      [weekday]: { ...(previous[weekday] ?? DEFAULT_DAY), ...patch },
    }));
  }

  /** "Hafta içi 09:00–18:00" — the shape most of these forms end up in. */
  function fillWeekdays() {
    setDays((previous) => {
      const next = { ...previous };
      for (const day of weekdays) {
        next[day.value] = {
          ...(previous[day.value] ?? DEFAULT_DAY),
          enabled: day.value >= 1 && day.value <= 5,
          startsAt: '09:00',
          endsAt: '18:00',
        };
      }
      return next;
    });
  }

  const schedule: ScheduleRow[] = weekdays
    .filter((day) => days[day.value]?.enabled)
    .map((day) => ({
      weekday: day.value,
      startsAt: days[day.value]!.startsAt,
      endsAt: days[day.value]!.endsAt,
    }));

  const weeklyMinutes = weekdays.reduce(
    (total, day) => total + (days[day.value]?.enabled ? durationMinutes(days[day.value]!) : 0),
    0,
  );

  // A therapist with no hours would be invisible in the team view; everything
  // else the server validates.
  const scheduleNeeded = role === 'therapist';
  const canSubmit =
    fullName.trim().length > 0 &&
    email.trim().length > 0 &&
    (!scheduleNeeded || schedule.length > 0);

  function submit() {
    invite.mutate(
      { fullName, email, role, title, employmentType, schedule },
      { onSuccess: () => router.back() },
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Screen safeAreaBottom={false}>
        <ScreenHeader title="Yeni çalışan" variant="close" centered />

        <TextField
          label="Ad soyad"
          value={fullName}
          onChangeText={setFullName}
          placeholder="Örn. Selin Demir"
          autoFocus
        />
        <TextField
          label="E-posta"
          value={email}
          onChangeText={setEmail}
          hint="Davet bağlantısı bu adrese gönderilir."
          placeholder="ad.soyad@klinik.com"
          autoCapitalize="none"
          keyboardType="email-address"
        />

        <View style={styles.field}>
          <Text style={styles.label}>Rol</Text>
          {ROLES.map((option) => {
            const selected = role === option.key;
            return (
              <Pressable
                key={option.key}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => setRole(option.key)}
                style={[styles.roleCard, selected && styles.roleCardSelected]}
              >
                <View style={styles.roleText}>
                  <Text style={[styles.roleName, selected && styles.roleNameSelected]}>
                    {option.label}
                  </Text>
                  <Text style={styles.roleDescription}>{option.description}</Text>
                </View>
                <View style={[styles.radio, selected && styles.radioSelected]}>
                  {selected ? <Icon name="check" size={13} color={colors.onAccent} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <TextField
          label="Unvan"
          value={title}
          onChangeText={setTitle}
          placeholder="Örn. Fizyoterapist"
        />

        <View style={styles.field}>
          <Text style={styles.label}>Çalışma tipi</Text>
          <View style={styles.segment}>
            <SegmentButton
              label="Tam zamanlı"
              selected={employmentType === 'full_time'}
              onPress={() => setEmploymentType('full_time')}
            />
            <SegmentButton
              label="Yarı zamanlı"
              selected={employmentType === 'part_time'}
              onPress={() => setEmploymentType('part_time')}
            />
          </View>
        </View>

        {/* Only a therapist has a weekly therapy schedule: it is what planned
            hours and overtime are measured against. */}
        {scheduleNeeded ? (
          <View style={styles.field}>
            <View style={styles.scheduleHeader}>
              <Text style={styles.sectionTitle}>HAFTALIK ÇALIŞMA PLANI</Text>
              <Pressable accessibilityRole="button" onPress={fillWeekdays} hitSlop={8}>
                <Text style={styles.quickFill}>Hafta içi 09:00–18:00 doldur</Text>
              </Pressable>
            </View>

            <Card style={styles.scheduleCard}>
              {weekdays.map((day, index) => {
                const state = days[day.value] ?? DEFAULT_DAY;
                return (
                  <View
                    key={day.value}
                    style={[styles.dayRow, index < weekdays.length - 1 && styles.divider]}
                  >
                    <Text style={styles.dayName}>{day.short}</Text>
                    <Switch
                      accessibilityLabel={day.label}
                      value={state.enabled}
                      onValueChange={(enabled) => setDay(day.value, { enabled })}
                      trackColor={{ false: colors.border, true: colors.primary }}
                      thumbColor={colors.surface}
                    />

                    {state.enabled ? (
                      <View style={styles.times}>
                        <TextField
                          value={state.startsAt}
                          onChangeText={(text) => setDay(day.value, { startsAt: text })}
                          placeholder="09:00"
                          keyboardType="numbers-and-punctuation"
                          maxLength={5}
                          containerStyle={styles.time}
                          accessibilityLabel={`${day.label} başlangıç`}
                        />
                        <Text style={styles.dash}>–</Text>
                        <TextField
                          value={state.endsAt}
                          onChangeText={(text) => setDay(day.value, { endsAt: text })}
                          placeholder="18:00"
                          keyboardType="numbers-and-punctuation"
                          maxLength={5}
                          containerStyle={styles.time}
                          accessibilityLabel={`${day.label} bitiş`}
                        />
                      </View>
                    ) : (
                      <Text style={styles.closed}>Kapalı</Text>
                    )}
                  </View>
                );
              })}
            </Card>

            <Text style={styles.total}>
              Haftalık plan toplamı: {formatHours(weeklyMinutes)} saat
            </Text>
          </View>
        ) : null}

        {invite.isError ? <Text style={styles.error}>{invite.error.message}</Text> : null}

        <Button
          label="Davet gönder"
          icon="send"
          onPress={submit}
          disabled={!canSubmit}
          loading={invite.isPending}
          fullWidth
        />
        <Text style={styles.footerNote}>
          Çalışan, e-postasındaki bağlantıyla şifresini belirleyip giriş yapar.
        </Text>
      </Screen>
    </KeyboardAvoidingView>
  );
}

function SegmentButton({
  label,
  selected,
  onPress,
}: Readonly<{ label: string; selected: boolean; onPress: () => void }>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.segmentButton, selected && styles.segmentButtonSelected]}
    >
      <Text style={[styles.segmentLabel, selected && styles.segmentLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  field: { gap: spacing.sm },
  label: { ...typography.bodyStrong, color: colors.text },
  sectionTitle: { ...typography.label, color: colors.textMuted, letterSpacing: 1 },

  roleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  roleCardSelected: { borderColor: colors.primary, borderWidth: 2 },
  roleText: { flex: 1, gap: 2 },
  roleName: { ...typography.bodyStrong, color: colors.text },
  roleNameSelected: { color: colors.primary },
  roleDescription: { ...typography.caption, color: colors.textMuted },
  radio: {
    width: 22,
    height: 22,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: { backgroundColor: colors.primary, borderColor: colors.primary },

  segment: {
    flexDirection: 'row',
    gap: spacing.xs,
    padding: 4,
    borderRadius: radius.md,
    backgroundColor: colors.neutralSoft,
  },
  segmentButton: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  segmentButtonSelected: { backgroundColor: colors.surface },
  segmentLabel: { ...typography.body, color: colors.textMuted },
  segmentLabelSelected: { color: colors.text, fontWeight: '600' },

  scheduleHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  quickFill: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  scheduleCard: { paddingVertical: 0 },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  dayName: { ...typography.bodyStrong, color: colors.text, width: 36 },
  closed: { ...typography.caption, color: colors.textMuted, flex: 1, textAlign: 'right' },
  times: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.xs,
  },
  time: { width: 76 },
  dash: { ...typography.caption, color: colors.textMuted },
  total: { ...typography.caption, color: colors.textMuted },

  error: { ...typography.caption, color: colors.danger },
  footerNote: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
});
