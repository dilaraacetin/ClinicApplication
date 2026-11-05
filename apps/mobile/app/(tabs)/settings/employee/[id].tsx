import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Avatar,
  Badge,
  BottomSheet,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Icon,
  Screen,
  SkeletonList,
} from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useSession, type Role } from '@/features/auth/session';
import {
  useEmployee,
  useEmployeeEmails,
  useEmployeeRecordSummary,
  useFutureAppointments,
  useResendInvite,
  useSetEmployeeStatus,
  type Employee,
} from '@/features/team/employees';
import { useUpdateProfile, useWorkSchedules } from '@/features/settings/api';
import { formatDate, formatDateMedium, formatDateTime } from '@/lib/format';
import { roleLabels, weekdays } from '@/lib/labels';
import { colors, radius, spacing, typography } from '@/lib/theme';

const ROLE_SUMMARY: Record<Role, string> = {
  admin: 'Tüm ekip, mesai ve klinik ayarlarına erişir.',
  therapist: 'Yalnızca kendi programını ve hastalarını görür.',
  receptionist: 'Randevu, hasta kaydı ve ödeme işlemlerini yapar.',
};

/** Employee detail (docs/04 § 3.3). */
export default function EmployeeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { isAdmin, profile } = useSession();

  const employee = useEmployee(id);
  const schedules = useWorkSchedules();
  const emails = useEmployeeEmails();
  const setStatus = useSetEmployeeStatus();
  const resend = useResendInvite();
  const future = useFutureAppointments(id);

  const [confirming, setConfirming] = useState(false);
  const [changingRole, setChangingRole] = useState(false);

  if (!isAdmin) {
    return (
      <Screen safeAreaBottom={false}>
        <ScreenHeader title="Çalışan" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="Çalışan bilgilerini yalnızca klinik yöneticisi düzenleyebilir."
        />
      </Screen>
    );
  }

  if (employee.isPending) {
    return (
      <Screen safeAreaBottom={false}>
        <ScreenHeader title="Çalışan" />
        <SkeletonList rows={3} rowHeight={110} />
      </Screen>
    );
  }

  const person = employee.data;
  if (!person) {
    return (
      <Screen safeAreaBottom={false}>
        <ScreenHeader title="Çalışan" />
        <EmptyState title="Çalışan bulunamadı" />
      </Screen>
    );
  }

  const isSelf = person.id === profile?.id;
  const futureCount = future.data?.length ?? 0;
  const email = emails.data?.get(person.id) ?? null;

  const weeklyMinutes = (schedules.data ?? [])
    .filter((row) => row.therapistId === person.id)
    .reduce((total, row) => total + minutesBetween(row.startsAt, row.endsAt), 0);

  return (
    <Screen safeAreaBottom={false}>
      <ScreenHeader title="Çalışan" centered />

      <Card>
        <View style={styles.identity}>
          <Avatar name={person.fullName} size={52} muted={!person.isActive} />
          <View style={styles.identityText}>
            <Text style={styles.name}>{person.fullName}</Text>
            <Text style={styles.meta}>
              {[person.title, roleLabels[person.role]].filter(Boolean).join(' · ')}
            </Text>
          </View>
          {person.status === 'invited' ? (
            <Badge label="Davetli" variant="warning" />
          ) : person.status === 'inactive' ? (
            <Badge label="Pasif" variant="danger" />
          ) : (
            <Badge label="Aktif" variant="success" />
          )}
        </View>

        <View style={styles.chips}>
          {email ? <Chip label={email} /> : null}
          <Chip
            label={[
              person.employmentType === 'part_time' ? 'Yarı zamanlı' : 'Tam zamanlı',
              weeklyMinutes > 0 ? `${formatHours(weeklyMinutes)} sa/hafta` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          {person.activatedAt ? (
            <Chip label={`Başlangıç ${formatDate(person.activatedAt)}`} />
          ) : person.invitedAt ? (
            <Chip label={`Davet ${formatDate(person.invitedAt)}`} />
          ) : null}
          {/* "12 Oca 2026'da ayrıldı" needs the Turkish locative suffix, which
              changes with the month's last vowel; a fixed 'de is wrong half the
              time, so the label carries the date instead of a sentence. */}
          {person.deactivatedAt ? (
            <Chip label={`Ayrılış ${formatDateMedium(person.deactivatedAt)}`} />
          ) : null}
        </View>

        {person.status === 'invited' ? (
          <Pressable
            accessibilityRole="button"
            disabled={resend.isPending}
            onPress={() => resend.mutate(person.id)}
            style={styles.inlineAction}
          >
            <Text style={styles.link}>
              {resend.isPending ? 'Gönderiliyor…' : 'Daveti yeniden gönder'}
            </Text>
          </Pressable>
        ) : null}
        {resend.isSuccess ? <Text style={styles.success}>Davet yeniden gönderildi.</Text> : null}
        {resend.isError ? <Text style={styles.error}>{resend.error.message}</Text> : null}
      </Card>

      {person.isActive ? (
        <ActiveSections
          person={person}
          isSelf={isSelf}
          futureCount={futureCount}
          onChangeRole={() => setChangingRole(true)}
          onDeactivate={() => setConfirming(true)}
        />
      ) : (
        <InactiveSections
          person={person}
          onReactivate={() => setStatus.mutate({ profileId: person.id, active: true })}
          reactivating={setStatus.isPending}
        />
      )}

      {setStatus.isError ? <Text style={styles.error}>{setStatus.error.message}</Text> : null}

      <RolePicker
        person={person}
        visible={changingRole}
        disabled={isSelf}
        onClose={() => setChangingRole(false)}
      />

      <ConfirmDialog
        visible={confirming}
        onClose={() => setConfirming(false)}
        icon="userMinus"
        tone="danger"
        title={`${person.fullName} pasife alınacak`}
        description="Hesap kapatıldığında çalışan uygulamaya giriş yapamaz ve yeni randevu ataması alamaz."
        confirmLabel="Pasife al"
        loading={setStatus.isPending}
        onConfirm={() =>
          setStatus.mutate(
            { profileId: person.id, active: false },
            {
              onSuccess: () => {
                setConfirming(false);
                if (futureCount > 0) {
                  router.push(`/(tabs)/settings/reassign/${person.id}`);
                }
              },
            },
          )
        }
      >
        <View style={styles.warningBox}>
          <Icon name="bell" size={16} color={colors.warningText} />
          <Text style={styles.warningText}>
            {futureCount > 0 ? (
              <>
                <Text style={styles.warningStrong}>{futureCount} gelecek randevusu var;</Text>{' '}
                işlemden sonra bunları başka terapiste atamanız gerekir.{' '}
              </>
            ) : null}
            Seans notları ve geçmiş kayıtlar korunur.
          </Text>
        </View>
      </ConfirmDialog>
    </Screen>
  );
}

function ActiveSections({
  person,
  isSelf,
  futureCount,
  onChangeRole,
  onDeactivate,
}: Readonly<{
  person: Employee;
  isSelf: boolean;
  futureCount: number;
  onChangeRole: () => void;
  onDeactivate: () => void;
}>) {
  const router = useRouter();
  const schedules = useWorkSchedules();

  const rows = (schedules.data ?? []).filter((row) => row.therapistId === person.id);
  const weeklyMinutes = rows.reduce(
    (total, row) => total + minutesBetween(row.startsAt, row.endsAt),
    0,
  );

  return (
    <>
      <Text style={styles.sectionTitle}>ROL</Text>
      <Card>
        <View style={styles.roleRow}>
          <View style={styles.roleIcon}>
            <Icon name="patients" size={20} color={colors.primary} />
          </View>
          <View style={styles.roleText}>
            <Text style={styles.roleName}>{roleLabels[person.role]}</Text>
            <Text style={styles.meta}>{ROLE_SUMMARY[person.role]}</Text>
          </View>
          <Button
            label="Değiştir"
            variant="secondary"
            onPress={onChangeRole}
            disabled={isSelf}
            style={styles.roleButton}
          />
        </View>
        {/* Changing your own role is how a clinic ends up without an admin; the
            database refuses it outright, so it is not offered either. */}
        {isSelf ? <Text style={styles.note}>Kendi rolünüzü değiştiremezsiniz.</Text> : null}
      </Card>

      {person.role === 'therapist' ? (
        <>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>ÇALIŞMA PLANI</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/(tabs)/settings/schedules')}
              hitSlop={8}
            >
              <Text style={styles.link}>Planı düzenle</Text>
            </Pressable>
          </View>

          <Card style={styles.scheduleCard}>
            {weekdays.map((day, index) => {
              const row = rows.find((item) => item.weekday === day.value);
              return (
                <View
                  key={day.value}
                  style={[styles.dayRow, index < weekdays.length - 1 && styles.divider]}
                >
                  <Text style={styles.dayName}>{day.short}</Text>
                  {row ? (
                    <>
                      <Text style={styles.dayHours}>
                        {row.startsAt} – {row.endsAt}
                      </Text>
                      <Text style={styles.dayTotal}>
                        {formatHours(minutesBetween(row.startsAt, row.endsAt))} sa
                      </Text>
                    </>
                  ) : (
                    <Text style={styles.dayClosed}>Kapalı</Text>
                  )}
                </View>
              );
            })}
          </Card>
          <Text style={styles.total}>Haftalık plan toplamı: {formatHours(weeklyMinutes)} saat</Text>

          <Card>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/team/${person.id}`)}
              style={styles.menuRow}
            >
              <View style={styles.roleIcon}>
                <Icon name="reports" size={20} color={colors.primary} />
              </View>
              <View style={styles.roleText}>
                <Text style={styles.roleName}>Mesai ve performans detayı</Text>
                <Text style={styles.meta}>Haftalık saatler, ekstra mesai ve hastalar</Text>
              </View>
              <Icon name="chevron" size={18} color={colors.textMuted} />
            </Pressable>
          </Card>
        </>
      ) : null}

      <Text style={styles.dangerTitle}>TEHLİKELİ İŞLEMLER</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: isSelf }}
        disabled={isSelf}
        onPress={onDeactivate}
        style={[styles.dangerCard, isSelf && styles.dangerDisabled]}
      >
        <View style={styles.dangerIcon}>
          <Icon name="userMinus" size={20} color={colors.danger} />
        </View>
        <View style={styles.roleText}>
          <Text style={styles.dangerLabel}>Pasife al</Text>
          <Text style={styles.meta}>Oturum açması engellenir; kayıtlar korunur.</Text>
          {futureCount > 0 ? (
            <Text style={styles.warningInline}>{futureCount} gelecek randevusu var.</Text>
          ) : null}
        </View>
        <Icon name="chevron" size={18} color={colors.danger} />
      </Pressable>
      {isSelf ? <Text style={styles.note}>Kendi hesabınızı pasife alamazsınız.</Text> : null}
    </>
  );
}

function InactiveSections({
  person,
  onReactivate,
  reactivating,
}: Readonly<{ person: Employee; onReactivate: () => void; reactivating: boolean }>) {
  const summary = useEmployeeRecordSummary(person.id);

  const rows: { label: string; value: string }[] = [
    { label: 'Randevu işlemi', value: String(summary.data?.appointmentActions ?? 0) },
    { label: 'Ödeme kaydı', value: String(summary.data?.paymentRecords ?? 0) },
    { label: 'Seans notu', value: String(summary.data?.sessionNotes ?? 0) },
    {
      label: 'Çalışma dönemi',
      value:
        summary.data?.startedAt && summary.data.endedAt
          ? `${formatDate(summary.data.startedAt)} – ${formatDate(summary.data.endedAt)}`
          : '—',
    },
    {
      label: 'Son giriş',
      value: summary.data?.lastSignInAt ? formatDateTime(summary.data.lastSignInAt) : '—',
    },
  ];

  return (
    <>
      <View style={styles.keptNotice}>
        <Icon name="lock" size={16} color={colors.textMuted} />
        <Text style={styles.meta}>
          Bu hesabın notları, mesai ve işlem geçmişi korunuyor; oturum açması engellendi.
        </Text>
      </View>

      <Text style={styles.sectionTitle}>KORUNAN KAYITLAR</Text>
      {summary.isPending ? (
        <SkeletonList rows={1} rowHeight={180} />
      ) : (
        <Card style={styles.scheduleCard}>
          {rows.map((row, index) => (
            <View
              key={row.label}
              style={[styles.dayRow, index < rows.length - 1 && styles.divider]}
            >
              <Text style={styles.keptLabel}>{row.label}</Text>
              <Text style={styles.keptValue}>{row.value}</Text>
            </View>
          ))}
        </Card>
      )}

      <Button
        label="Tekrar aktife al"
        variant="secondary"
        icon="check"
        onPress={onReactivate}
        loading={reactivating}
        fullWidth
        style={styles.reactivate}
      />
      {/* The account comes back as it was — same role, same schedule, same
          password. Reactivation does not re-invite; saying otherwise here would
          promise something the app does not do. */}
      <Text style={styles.footerNote}>
        Aktife alındığında rolü ve çalışma planı olduğu gibi geri gelir; çalışan mevcut şifresiyle
        giriş yapar.
      </Text>
    </>
  );
}

function RolePicker({
  person,
  visible,
  disabled,
  onClose,
}: Readonly<{ person: Employee; visible: boolean; disabled: boolean; onClose: () => void }>) {
  const update = useUpdateProfile();
  const roles: Role[] = ['therapist', 'receptionist', 'admin'];

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Rol" subtitle={person.fullName}>
      {roles.map((role) => {
        const selected = person.role === role;
        return (
          <Pressable
            key={role}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            disabled={disabled || update.isPending}
            onPress={() => update.mutate({ id: person.id, role }, { onSuccess: onClose })}
            style={[styles.roleCard, selected && styles.roleCardSelected]}
          >
            <View style={styles.roleText}>
              <Text style={[styles.roleName, selected && styles.roleNameSelected]}>
                {roleLabels[role]}
              </Text>
              <Text style={styles.meta}>{ROLE_SUMMARY[role]}</Text>
            </View>
            <View style={[styles.radio, selected && styles.radioSelected]}>
              {selected ? <Icon name="check" size={13} color={colors.onAccent} /> : null}
            </View>
          </Pressable>
        );
      })}
      {update.isError ? <Text style={styles.error}>{update.error.message}</Text> : null}
    </BottomSheet>
  );
}

function Chip({ label }: Readonly<{ label: string }>) {
  return (
    <View style={styles.chip}>
      <Text style={styles.chipLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** `09:00`–`17:30` as minutes; the schedule stores HH:MM strings. */
function minutesBetween(startsAt: string, endsAt: string): number {
  const [startHour, startMinute] = startsAt.split(':').map(Number);
  const [endHour, endMinute] = endsAt.split(':').map(Number);
  if ([startHour, startMinute, endHour, endMinute].some((part) => !Number.isFinite(part))) {
    return 0;
  }
  return Math.max(0, endHour! * 60 + endMinute! - (startHour! * 60 + startMinute!));
}

function formatHours(minutes: number): string {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(minutes / 60);
}

const styles = StyleSheet.create({
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  identityText: { flex: 1, gap: 2 },
  name: { ...typography.h3, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.md },
  chip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.sm,
    backgroundColor: colors.neutralSoft,
  },
  chipLabel: { ...typography.label, color: colors.textMuted, fontWeight: '400' },

  inlineAction: { marginTop: spacing.md },
  link: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  success: { ...typography.caption, color: colors.primary, marginTop: spacing.xs },

  sectionTitle: { ...typography.label, color: colors.textMuted, letterSpacing: 1 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },

  roleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  roleIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleText: { flex: 1, gap: 2 },
  roleName: { ...typography.bodyStrong, color: colors.text },
  roleNameSelected: { color: colors.primary },
  roleButton: { paddingHorizontal: spacing.lg },

  roleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  roleCardSelected: { borderColor: colors.primary, borderWidth: 2 },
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

  scheduleCard: { paddingVertical: 0 },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  dayName: { ...typography.bodyStrong, color: colors.text, width: 36 },
  dayHours: { ...typography.body, color: colors.text, flex: 1 },
  dayTotal: { ...typography.caption, color: colors.textMuted },
  dayClosed: { ...typography.body, color: colors.textMuted, flex: 1 },
  total: { ...typography.caption, color: colors.textMuted },

  menuRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },

  dangerTitle: { ...typography.label, color: colors.danger, letterSpacing: 1 },
  dangerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  dangerDisabled: { opacity: 0.45 },
  dangerIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerLabel: { ...typography.bodyStrong, color: colors.danger },
  warningInline: { ...typography.label, color: colors.warningText, fontWeight: '400' },

  warningBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningSoft,
  },
  warningText: { ...typography.caption, color: colors.warningText, flex: 1 },
  warningStrong: { fontWeight: '700' },

  keptNotice: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.neutralSoft,
  },
  keptLabel: { ...typography.body, color: colors.text, flex: 1 },
  keptValue: { ...typography.bodyStrong, color: colors.text },
  reactivate: { borderColor: colors.primary },
  footerNote: { ...typography.caption, color: colors.textMuted },

  note: { ...typography.label, color: colors.textMuted, fontWeight: '400', marginTop: spacing.sm },
  error: { ...typography.caption, color: colors.danger },
});
