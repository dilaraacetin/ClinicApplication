import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, ErrorState, Icon, Screen, SkeletonList } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useSession } from '@/features/auth/session';
import {
  useNotificationPreferences,
  useNotificationTypes,
  useSetNotificationPreference,
  type NotificationTypeInfo,
} from '@/features/notifications/api';
import { colors, radius, spacing, typography } from '@/lib/theme';

/**
 * Settings > Notifications (docs/05 § 3).
 *
 * A type switched off produces nothing at all — no push and no row in the
 * centre — because the check happens where the notification is created, not
 * where it is displayed.
 */
export default function NotificationSettingsScreen() {
  const router = useRouter();
  const { isAdmin } = useSession();
  const types = useNotificationTypes();
  const preferences = useNotificationPreferences();
  const setPreference = useSetNotificationPreference();

  const list = types.data ?? [];
  const mine = list.filter((info) => info.audience === 'therapist');
  // An admin also works as a therapist in small clinics, so they get both
  // groups; a therapist is not shown switches for events they never receive.
  const admin = isAdmin ? list.filter((info) => info.audience === 'admin') : [];

  function renderGroup(items: NotificationTypeInfo[]) {
    return (
      <Card style={styles.card}>
        {items.map((info, index) => {
          // No stored row means the type is on.
          const enabled = preferences.data?.get(info.type) ?? true;
          return (
            <View key={info.type} style={[styles.row, index < items.length - 1 && styles.divider]}>
              <View style={styles.text}>
                <Text style={styles.label}>{info.label}</Text>
                <Text style={styles.description}>{info.description}</Text>
              </View>
              <Switch
                accessibilityLabel={info.label}
                value={enabled}
                disabled={setPreference.isPending}
                onValueChange={(next) => setPreference.mutate({ type: info.type, enabled: next })}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.surface}
              />
            </View>
          );
        })}
      </Card>
    );
  }

  return (
    <Screen safeAreaBottom={false}>
      <ScreenHeader title="Bildirimler" />

      {types.isPending || preferences.isPending ? (
        <SkeletonList rows={3} rowHeight={80} />
      ) : types.isError ? (
        <ErrorState onRetry={() => void types.refetch()} />
      ) : (
        <>
          <Text style={styles.sectionTitle}>PROGRAMIM</Text>
          {renderGroup(mine)}

          {/* Only an admin has these, so the heading says so rather than the
              screen quietly showing a different list to different people. */}
          {admin.length > 0 ? (
            <>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>YÖNETİM</Text>
                <View style={styles.adminChip}>
                  <Icon name="lock" size={11} color={colors.primary} />
                  <Text style={styles.adminChipLabel}>Yalnızca yönetici</Text>
                </View>
              </View>
              {renderGroup(admin)}
            </>
          ) : null}
        </>
      )}

      <View style={styles.note}>
        <Icon name="lock" size={14} color={colors.textMuted} />
        <Text style={styles.noteText}>
          Bildirim içeriklerinde hasta bilgisi yer almaz; ayrıntılar yalnızca uygulama içinde
          görünür.
        </Text>
      </View>

      {/* Saying it is one thing; showing the actual lock screen is what makes
          it believable. */}
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/notification-preview')}
        style={styles.previewLink}
        hitSlop={8}
      >
        <Icon name="bell" size={16} color={colors.primary} />
        <Text style={styles.previewLabel}>Bildirim nasıl görünür?</Text>
      </Pressable>

      {setPreference.isError ? (
        <Text style={styles.error}>Tercih kaydedilemedi. Tekrar deneyin.</Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { ...typography.label, color: colors.textMuted, letterSpacing: 1 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  adminChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  adminChipLabel: { ...typography.label, color: colors.primary, fontSize: 11 },

  card: { paddingVertical: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  text: { flex: 1, gap: 2 },
  label: { ...typography.bodyStrong, color: colors.text },
  description: { ...typography.caption, color: colors.textMuted },

  note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  noteText: { ...typography.caption, color: colors.textMuted, flex: 1 },
  previewLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  previewLabel: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  error: { ...typography.caption, color: colors.danger },
});
