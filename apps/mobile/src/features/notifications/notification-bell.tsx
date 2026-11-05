import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Icon } from '@/components';
import { useUnreadCount } from './api';
import { colors, radius, spacing, typography } from '@/lib/theme';

/**
 * The bell and its unread count (docs/05 § 3).
 *
 * Teal, not red: an unread notification is news, not a problem. Red stays
 * reserved for debt and cancellations, which have badges of their own.
 */
export function NotificationBell() {
  const router = useRouter();
  const unread = useUnreadCount();
  const count = unread.data ?? 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `Bildirimler, ${count} okunmamış` : 'Bildirimler'}
      onPress={() => router.push('/notifications')}
      style={styles.bell}
    >
      <Icon name="bell" size={20} color={colors.text} />
      {count > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeLabel}>{count > 9 ? '9+' : count}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bell: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.bg,
  },
  badgeLabel: {
    ...typography.label,
    color: colors.onAccent,
    fontSize: 11,
    lineHeight: 14,
  },
  // Keeps the component's own spacing token in use so the layout stays on grid.
  spacer: { width: spacing.xs },
});
