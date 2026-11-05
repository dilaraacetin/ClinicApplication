/**
 * The in-app notification centre (docs/05 § 3).
 *
 * Everything with detail in it is read from here — our own server, over RLS,
 * which returns only the caller's own rows. The push that woke the app carries
 * nothing but a generic sentence and a route; this is where the app finds out
 * what actually happened.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/features/auth/session';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

export type NotificationType =
  | 'appointment_assigned'
  | 'appointment_changed'
  | 'daily_agenda'
  | 'note_missing'
  | 'overtime_approved'
  | 'overtime_pending'
  | 'appointment_cancelled'
  | 'daily_summary';

export type AppNotification = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  deepLink: string | null;
  readAt: string | null;
  createdAt: string;
};

export type NotificationTypeInfo = {
  type: NotificationType;
  audience: 'therapist' | 'admin';
  label: string;
  description: string;
  /** The generic sentence a push carries — shown by the preview screen. */
  pushTitle: string;
  pushBody: string;
  sortOrder: number;
};

export function useNotifications() {
  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: async (): Promise<AppNotification[]> => {
      const { data, error } = await supabase
        .from('notifications')
        .select('id, type, title, body, deep_link, read_at, created_at')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) throw error;

      return (data ?? []).map((row) => ({
        id: row.id,
        type: row.type as NotificationType,
        title: row.title,
        body: row.body,
        deepLink: row.deep_link,
        readAt: row.read_at,
        createdAt: row.created_at,
      }));
    },
  });
}

/** Drives the teal count on the panel's bell. */
export function useUnreadCount() {
  const { profile } = useSession();

  return useQuery({
    queryKey: queryKeys.unreadNotifications,
    enabled: Boolean(profile),
    queryFn: async (): Promise<number> => {
      const { data, error } = await supabase.rpc('unread_notification_count');
      if (error) throw error;
      return data ?? 0;
    },
    // The panel is the first thing opened in the morning; a stale badge there
    // is worse than an extra request.
    staleTime: 30 * 1000,
  });
}

export function useMarkRead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('id', id)
        .is('read_at', null);

      if (error) throw error;
    },
    onSuccess: () => invalidate(queryClient),
  });
}

export function useMarkAllRead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('mark_all_notifications_read');
      if (error) throw error;
    },
    onSuccess: () => invalidate(queryClient),
  });
}

function invalidate(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
  void queryClient.invalidateQueries({ queryKey: queryKeys.unreadNotifications });
}

// ---------------------------------------------------------------------------
// Preferences (docs/05 § 3)
//
// A missing row means "on", so the screen renders the catalogue and overlays
// whatever the person has switched off.
// ---------------------------------------------------------------------------

/**
 * The whole catalogue, unfiltered.
 *
 * It used to drop the admin-only types here, using the role from the session —
 * and with `staleTime: Infinity` the query ran before the profile had loaded,
 * cached a therapist-only list, and never corrected itself. The catalogue is
 * the same for everyone; who sees which group is a rendering decision, made
 * where the role is read at render time.
 */
export function useNotificationTypes() {
  return useQuery({
    queryKey: queryKeys.notificationTypes,
    // The catalogue changes when the app is deployed, not while it runs.
    staleTime: Infinity,
    queryFn: async (): Promise<NotificationTypeInfo[]> => {
      const { data, error } = await supabase
        .from('notification_types')
        .select('type, audience, label, description, push_title, push_body, sort_order')
        .order('sort_order');

      if (error) throw error;

      return (data ?? []).map((row) => ({
        type: row.type as NotificationType,
        audience: row.audience as NotificationTypeInfo['audience'],
        label: row.label,
        description: row.description,
        pushTitle: row.push_title,
        pushBody: row.push_body,
        sortOrder: row.sort_order,
      }));
    },
  });
}

export function useNotificationPreferences() {
  return useQuery({
    queryKey: queryKeys.notificationPreferences,
    queryFn: async (): Promise<Map<string, boolean>> => {
      const { data, error } = await supabase
        .from('notification_preferences')
        .select('type, enabled');

      if (error) throw error;
      return new Map((data ?? []).map((row) => [row.type, row.enabled]));
    },
  });
}

export function useSetNotificationPreference() {
  const queryClient = useQueryClient();
  const { profile } = useSession();

  return useMutation({
    mutationFn: async (input: { type: string; enabled: boolean }) => {
      if (!profile) throw new Error('Oturum bulunamadı.');

      const { error } = await supabase
        .from('notification_preferences')
        .upsert(
          { profile_id: profile.id, type: input.type, enabled: input.enabled },
          { onConflict: 'profile_id,type' },
        );

      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationPreferences });
    },
  });
}
