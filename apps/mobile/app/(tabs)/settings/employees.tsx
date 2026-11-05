import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Fab,
  Icon,
  Screen,
  SkeletonList,
} from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useSession } from '@/features/auth/session';
import { useEmployees, useResendInvite, type Employee } from '@/features/team/employees';
import { formatDateMedium, formatDateShort } from '@/lib/format';
import { roleLabels } from '@/lib/labels';
import { colors, radius, spacing, typography } from '@/lib/theme';

/** Team management (docs/04 § 3.1) — the clinic's own staff list. */
export default function EmployeesScreen() {
  const router = useRouter();
  const { isAdmin } = useSession();
  const employees = useEmployees();
  const [showInactive, setShowInactive] = useState(false);

  if (!isAdmin) {
    return (
      <Screen safeAreaBottom={false}>
        <ScreenHeader title="Ekip yönetimi" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="Ekibi yalnızca klinik yöneticisi düzenleyebilir."
        />
      </Screen>
    );
  }

  const all = employees.data ?? [];
  const active = all.filter((person) => person.isActive);
  const inactive = all.filter((person) => !person.isActive);
  const visible = showInactive ? inactive : active;

  return (
    <Screen safeAreaBottom={false} bottomInset={80}>
      <ScreenHeader
        title="Ekip yönetimi"
        subtitle="Roller, davetler ve çalışma planları"
        subtitleBelow
        right={
          <View style={styles.adminBadge}>
            <Icon name="lock" size={12} color={colors.primary} />
            <Text style={styles.adminBadgeLabel}>Yönetici</Text>
          </View>
        }
      />

      <View style={styles.segment}>
        <SegmentButton
          label={`Aktif (${active.length})`}
          selected={!showInactive}
          onPress={() => setShowInactive(false)}
        />
        <SegmentButton
          label={`Pasif (${inactive.length})`}
          selected={showInactive}
          onPress={() => setShowInactive(true)}
        />
      </View>

      {employees.isPending ? (
        <SkeletonList rows={4} rowHeight={72} />
      ) : employees.isError ? (
        <ErrorState onRetry={() => void employees.refetch()} />
      ) : visible.length === 0 ? (
        <EmptyState
          title={showInactive ? 'Pasif çalışan yok' : 'Aktif çalışan yok'}
          description={
            showInactive
              ? 'Ayrılan çalışanlar burada listelenir; kayıtları silinmez.'
              : 'Yeni bir çalışanı davet ederek başlayın.'
          }
        />
      ) : (
        <Card style={styles.list}>
          {visible.map((person, index) => (
            <EmployeeRow
              key={person.id}
              person={person}
              last={index === visible.length - 1}
              onPress={() => router.push(`/(tabs)/settings/employee/${person.id}`)}
            />
          ))}
        </Card>
      )}

      <Fab
        icon="+"
        label="Çalışan ekle"
        onPress={() => router.push('/(tabs)/settings/employee-new')}
      />
    </Screen>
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

function EmployeeRow({
  person,
  last,
  onPress,
}: Readonly<{ person: Employee; last: boolean; onPress: () => void }>) {
  const resend = useResendInvite();

  const meta = [
    person.title,
    roleLabels[person.role],
    person.employmentType === 'part_time' ? 'yarı zamanlı' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={[styles.row, !last && styles.rowDivider]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${person.fullName}, ${meta}`}
        onPress={onPress}
        style={styles.rowMain}
      >
        <Avatar name={person.fullName} muted={!person.isActive} />
        <View style={styles.rowText}>
          <Text style={styles.name}>{person.fullName}</Text>
          <Text style={styles.meta} numberOfLines={1}>
            {person.status === 'invited'
              ? [person.title, 'Davetli'].filter(Boolean).join(' · ')
              : meta}
          </Text>
          {person.status === 'invited' && person.invitedAt ? (
            <Text style={styles.sub}>Davet gönderildi · {formatDateShort(person.invitedAt)}</Text>
          ) : null}
          {person.status === 'inactive' && person.deactivatedAt ? (
            <Text style={styles.sub}>Ayrılış · {formatDateMedium(person.deactivatedAt)}</Text>
          ) : null}
        </View>

        {/* Only an outstanding invitation can be sent again; the server refuses
            the rest, so the action is not offered for them. */}
        {person.status === 'invited' ? (
          <View style={styles.rowRight}>
            <Badge label="Davetli" variant="warning" />
            <Pressable
              accessibilityRole="button"
              disabled={resend.isPending}
              onPress={() => resend.mutate(person.id)}
              hitSlop={8}
            >
              <Text style={styles.resendLabel}>
                {resend.isPending ? 'Gönderiliyor…' : 'Yeniden gönder'}
              </Text>
            </Pressable>
          </View>
        ) : (
          <Icon name="chevron" size={18} color={colors.textMuted} />
        )}
      </Pressable>

      {resend.isError ? <Text style={styles.error}>{resend.error.message}</Text> : null}
      {resend.isSuccess ? <Text style={styles.sent}>Davet yeniden gönderildi.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  adminBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  adminBadgeLabel: { ...typography.label, color: colors.primary },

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

  list: { paddingVertical: 0 },
  row: { paddingVertical: spacing.sm },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowText: { flex: 1, gap: 2 },
  rowRight: { alignItems: 'flex-end', gap: spacing.xs },
  name: { ...typography.bodyStrong, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },
  sub: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  resendLabel: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  error: { ...typography.label, color: colors.danger, fontWeight: '400', marginTop: spacing.xs },
  sent: { ...typography.label, color: colors.primary, fontWeight: '400', marginTop: spacing.xs },
});
