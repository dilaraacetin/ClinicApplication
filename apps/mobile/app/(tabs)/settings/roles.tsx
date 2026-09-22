import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar, Badge, Card, EmptyState, ErrorState, Screen, SkeletonList } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useSession, type Role } from '@/features/auth/session';
import { useTeamProfiles, useUpdateProfile, type TeamProfile } from '@/features/settings/api';
import { roleLabels } from '@/lib/labels';
import { colors, radius, spacing, tabBarHeight, typography } from '@/lib/theme';

const ROLES: Role[] = ['admin', 'therapist', 'receptionist'];

const ROLE_SUMMARY: Record<Role, string> = {
  admin: 'Her şeyi görür; ekip, mesai, raporlar ve tanımlar yalnızca bu rolde.',
  therapist: 'Yalnızca kendi programını ve kendi hastalarını görür; seans notu yazar.',
  receptionist: 'Randevu, hasta ve ödeme işlemleri; mesai ve rapor modülünü görmez.',
};

export default function RolesScreen() {
  const { isAdmin, profile } = useSession();
  const profiles = useTeamProfiles();

  if (!isAdmin) {
    return (
      <Screen bottomInset={tabBarHeight}>
        <ScreenHeader title="Roller ve erişim" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="Rolleri yalnızca klinik yöneticisi değiştirebilir."
        />
      </Screen>
    );
  }

  return (
    <Screen bottomInset={tabBarHeight}>
      <ScreenHeader title="Roller ve erişim" subtitle="Erişim veritabanı seviyesinde zorlanır" />

      <Card tone="primary">
        {ROLES.map((role) => (
          <View key={role} style={styles.summaryRow}>
            <Badge label={roleLabels[role]} variant="success" />
            <Text style={styles.summaryText}>{ROLE_SUMMARY[role]}</Text>
          </View>
        ))}
      </Card>

      {profiles.isPending ? (
        <SkeletonList rows={4} rowHeight={110} />
      ) : profiles.isError ? (
        <ErrorState onRetry={() => void profiles.refetch()} />
      ) : (
        profiles.data.map((person) => (
          <PersonCard
            key={person.id}
            person={person}
            // Removing your own admin rights would lock you out of this screen.
            isSelf={person.id === profile?.id}
          />
        ))
      )}
    </Screen>
  );
}

function PersonCard({ person, isSelf }: Readonly<{ person: TeamProfile; isSelf: boolean }>) {
  const update = useUpdateProfile();

  return (
    <Card>
      <View style={styles.personRow}>
        <Avatar name={person.fullName} />
        <View style={styles.personText}>
          <Text style={styles.name}>{person.fullName}</Text>
          <Text style={styles.meta} numberOfLines={1}>
            {[person.title, person.employmentType === 'part_time' ? 'Yarı zamanlı' : 'Tam zamanlı']
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        {!person.isActive ? <Badge label="Pasif" variant="danger" /> : null}
      </View>

      <View style={styles.roleRow}>
        {ROLES.map((role) => {
          const selected = person.role === role;
          const locked = isSelf && !selected;
          return (
            <Pressable
              key={role}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: locked }}
              disabled={locked || update.isPending}
              onPress={() => update.mutate({ id: person.id, role })}
              style={[
                styles.roleChip,
                selected && styles.roleChipSelected,
                locked && styles.roleChipLocked,
              ]}
            >
              <Text style={[styles.roleLabel, selected && styles.roleLabelSelected]}>
                {roleLabels[role]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {isSelf ? (
        <Text style={styles.selfNote}>Kendi rolünüzü değiştiremezsiniz.</Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => update.mutate({ id: person.id, isActive: !person.isActive })}
          disabled={update.isPending}
          style={styles.toggle}
        >
          <Text style={styles.toggleLabel}>
            {person.isActive ? 'Hesabı pasife al' : 'Hesabı yeniden aktif et'}
          </Text>
        </Pressable>
      )}

      {update.isError ? (
        <Text style={styles.error}>Değişiklik kaydedilemedi. Tekrar deneyin.</Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  summaryText: { ...typography.caption, color: colors.text, flex: 1 },

  personRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  personText: { flex: 1, gap: 2 },
  name: { ...typography.h3, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },

  roleRow: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.md },
  roleChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralSoft,
  },
  roleChipSelected: { backgroundColor: colors.primarySoft },
  roleChipLocked: { opacity: 0.4 },
  roleLabel: { ...typography.label, color: colors.textMuted },
  roleLabelSelected: { color: colors.primary },

  selfNote: {
    ...typography.label,
    color: colors.textMuted,
    fontWeight: '400',
    marginTop: spacing.md,
  },
  toggle: { marginTop: spacing.md },
  toggleLabel: { ...typography.caption, color: colors.danger },
  error: { ...typography.caption, color: colors.danger, marginTop: spacing.sm },
});
