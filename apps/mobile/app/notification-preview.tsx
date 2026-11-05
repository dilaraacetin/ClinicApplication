import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { format } from 'date-fns';
import { tr } from 'date-fns/locale';
import { Icon } from '@/components';
import { useNotificationTypes } from '@/features/notifications/api';
import { colors, radius, spacing, typography } from '@/lib/theme';

/**
 * "Bildirim nasıl görünür?" (docs/05 § 3, page 27).
 *
 * A screen whose only job is to be believed. The preferences screen promises
 * that a push carries nothing about a patient; this shows the lock screen it
 * would actually produce, using the real catalogue text rather than a mock-up
 * — so if someone ever put a name in `notification_types.push_title`, it would
 * appear here.
 */
export default function NotificationPreviewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const types = useNotificationTypes();

  const sample = types.data?.[0];
  const now = new Date();

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.md }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Kapat"
        onPress={() => router.back()}
        hitSlop={10}
        style={styles.close}
      >
        <Icon name="close" size={20} color={colors.onAccent} />
      </Pressable>

      <View style={styles.clock}>
        <Text style={styles.date}>{format(now, 'EEEE, d MMMM', { locale: tr })}</Text>
        <Text style={styles.time}>{format(now, 'HH:mm')}</Text>
      </View>

      <View style={styles.notification}>
        <View style={styles.appIcon}>
          <Icon name="leaf" size={18} color={colors.onAccent} />
        </View>
        <View style={styles.notificationText}>
          <View style={styles.notificationHeader}>
            <Text style={styles.appName}>KLİNİKAPP</Text>
            <Text style={styles.when}>şimdi</Text>
          </View>
          <Text style={styles.notificationTitle}>
            {sample?.pushTitle ?? 'Programınıza yeni randevu eklendi'}
          </Text>
          <Text style={styles.notificationBody}>
            {sample?.pushBody ?? 'Ayrıntılar için uygulamayı açın.'}
          </Text>
        </View>
      </View>

      {/* Two blurred stand-ins, so the card above reads as one notification
          among others rather than as the whole screen. */}
      <View style={styles.ghost} />
      <View style={[styles.ghost, styles.ghostShort]} />

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        <Icon name="lock" size={14} color={colors.onAccentMuted} />
        <Text style={styles.footerText}>
          Bildirimde hasta adı, tanı veya saat bilgisi taşınmaz.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.primaryDark,
    paddingHorizontal: spacing.lg,
  },
  close: { alignSelf: 'flex-end' },

  clock: { alignItems: 'center', marginTop: spacing.xxl, marginBottom: spacing.xxl },
  date: { ...typography.body, color: colors.onAccent },
  time: { fontSize: 64, fontWeight: '300', color: colors.onAccent, letterSpacing: -1 },

  notification: {
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  appIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notificationText: { flex: 1, gap: 2 },
  notificationHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  appName: { ...typography.label, color: colors.text, letterSpacing: 0.6 },
  when: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  notificationTitle: { ...typography.bodyStrong, color: colors.text },
  notificationBody: { ...typography.caption, color: colors.textMuted },

  ghost: {
    height: 56,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.18)',
    marginTop: spacing.sm,
  },
  ghostShort: { height: 40, marginHorizontal: spacing.lg },

  footer: {
    marginTop: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  footerText: { ...typography.caption, color: colors.onAccentMuted, textAlign: 'center' },
});
