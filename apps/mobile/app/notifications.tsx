import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { formatDistanceToNow, isToday, isYesterday } from 'date-fns';
import { tr } from 'date-fns/locale';
import {
  Card,
  EmptyState,
  ErrorState,
  Icon,
  Screen,
  SkeletonList,
  type IconName,
} from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import {
  useMarkAllRead,
  useMarkRead,
  useNotifications,
  type AppNotification,
  type NotificationType,
} from '@/features/notifications/api';
import { formatDateMedium } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

/** One glyph per kind, so the list is scannable without reading every line. */
const TYPE_ICONS: Record<NotificationType, IconName> = {
  appointment_assigned: 'calendarCheck',
  appointment_changed: 'calendar',
  appointment_cancelled: 'close',
  daily_agenda: 'panel',
  daily_summary: 'reports',
  note_missing: 'note',
  overtime_pending: 'hourglass',
  overtime_approved: 'check',
};

/**
 * Colour says what kind of thing this is, and follows the app's rule: red is
 * reserved for a cancellation, amber for something waiting on you, teal for
 * everything else. A notification that has been read drops to grey.
 */
const TYPE_TONES: Partial<Record<NotificationType, 'danger' | 'warning'>> = {
  appointment_cancelled: 'danger',
  overtime_pending: 'warning',
};

/**
 * The notification centre (docs/05 § 3).
 *
 * This is the detailed copy: it runs against our own server, so a row here may
 * name the patient — unlike the push that pointed at it.
 */
export default function NotificationsScreen() {
  const router = useRouter();
  const notifications = useNotifications();
  const markAllRead = useMarkAllRead();

  const list = useMemo(() => notifications.data ?? [], [notifications.data]);
  const unread = list.filter((item) => item.readAt === null).length;

  // Grouped by day, newest first. The query already sorts, so walking it in
  // order keeps the groups in order too.
  const groups = useMemo(() => {
    const byDay = new Map<string, AppNotification[]>();
    for (const item of list) {
      const key = dayLabel(item.createdAt);
      const bucket = byDay.get(key);
      if (bucket) bucket.push(item);
      else byDay.set(key, [item]);
    }
    return [...byDay.entries()];
  }, [list]);

  return (
    <Screen>
      <ScreenHeader
        title="Bildirimler"
        subtitle={unread > 0 ? `${unread} okunmamış` : undefined}
        subtitleBelow
        right={
          unread > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => markAllRead.mutate()}
              disabled={markAllRead.isPending}
              hitSlop={8}
            >
              <Text style={styles.action}>Tümünü okundu say</Text>
            </Pressable>
          ) : null
        }
      />

      {notifications.isPending ? (
        <SkeletonList rows={5} rowHeight={72} />
      ) : notifications.isError ? (
        <ErrorState onRetry={() => void notifications.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon="bell"
          title="Şimdilik her şey yolunda"
          description="Onay bekleyen iş, iptal veya program değişikliği olduğunda burada görünecek."
          actionLabel="Bildirim ayarları"
          onAction={() => router.push('/(tabs)/settings/notifications')}
        />
      ) : (
        <>
          {groups.map(([label, items]) => (
            <View key={label} style={styles.group}>
              <Text style={styles.groupLabel}>{label}</Text>
              <Card style={styles.list}>
                {items.map((item, index) => (
                  <NotificationRow
                    key={item.id}
                    notification={item}
                    last={index === items.length - 1}
                  />
                ))}
              </Card>
            </View>
          ))}

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/(tabs)/settings/notifications')}
            style={styles.settingsLink}
            hitSlop={8}
          >
            <Icon name="settings" size={16} color={colors.primary} />
            <Text style={styles.action}>Bildirim ayarları</Text>
          </Pressable>
        </>
      )}
    </Screen>
  );
}

/** `BUGÜN` / `DÜN` / `21 Eyl 2026` — the heading each day's batch sits under. */
function dayLabel(iso: string): string {
  const date = new Date(iso);
  if (isToday(date)) return 'BUGÜN';
  if (isYesterday(date)) return 'DÜN';
  return formatDateMedium(date).toLocaleUpperCase('tr-TR');
}

function NotificationRow({
  notification,
  last,
}: Readonly<{ notification: AppNotification; last: boolean }>) {
  const router = useRouter();
  const markRead = useMarkRead();
  const unread = notification.readAt === null;
  const tone = TYPE_TONES[notification.type];

  function open() {
    if (unread) markRead.mutate(notification.id);
    if (notification.deepLink) router.push(notification.deepLink as Href);
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${notification.title}. ${notification.body}`}
      accessibilityState={{ selected: unread }}
      onPress={open}
      style={[styles.row, unread && styles.rowUnread, !last && styles.divider]}
    >
      {/* Unread is a teal bar down the edge, not a red dot: news is not a
          problem to fix, and red stays for debt and cancellations. */}
      {unread ? <View style={styles.unreadBar} /> : null}

      <View
        style={[
          styles.iconTile,
          // A read notification loses its colour; what is left is a record.
          !unread
            ? styles.iconNeutral
            : tone === 'danger'
              ? styles.iconDanger
              : tone === 'warning'
                ? styles.iconWarning
                : styles.iconPrimary,
        ]}
      >
        <Icon
          name={TYPE_ICONS[notification.type]}
          size={18}
          color={
            !unread
              ? colors.textMuted
              : tone === 'danger'
                ? colors.danger
                : tone === 'warning'
                  ? colors.warningText
                  : colors.primary
          }
        />
      </View>

      <View style={styles.text}>
        <Text style={[styles.title, unread && styles.titleUnread]}>{notification.title}</Text>
        <Text style={styles.body}>{notification.body}</Text>
      </View>

      <Text style={styles.time}>
        {formatDistanceToNow(new Date(notification.createdAt), { addSuffix: true, locale: tr })}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  action: { ...typography.caption, color: colors.primary, fontWeight: '600' },

  group: { gap: spacing.xs },
  groupLabel: { ...typography.label, color: colors.textMuted, letterSpacing: 1 },
  list: { paddingVertical: 0, paddingHorizontal: 0, overflow: 'hidden' },

  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  rowUnread: { backgroundColor: colors.primarySoft },
  unreadBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: colors.primary,
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },

  iconTile: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Only ever drawn on an unread row, which is already teal — so the tile is
  // white to stay visible against it.
  iconPrimary: { backgroundColor: colors.surface },
  iconDanger: { backgroundColor: colors.dangerSoft },
  iconWarning: { backgroundColor: colors.warningSoft },
  iconNeutral: { backgroundColor: colors.neutralSoft },

  text: { flex: 1, gap: 2 },
  title: { ...typography.body, color: colors.text },
  titleUnread: { fontWeight: '700' },
  body: { ...typography.caption, color: colors.textMuted },
  time: {
    ...typography.label,
    color: colors.textMuted,
    fontWeight: '400',
    maxWidth: 76,
    textAlign: 'right',
  },

  settingsLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
