import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useSession } from '@/features/auth/session';
import { deepLinkOf } from './push';

/**
 * `useLastNotificationResponse` is unavailable on web, so the hook lives in a
 * child that is not rendered there.
 */
export function NotificationRouter() {
  if (Platform.OS === 'web') return null;
  return <NativeNotificationRouter />;
}

/**
 * Opens the route of a tapped push, including the one that cold-started the
 * app. Waits for a session so it does not fight the auth route guard.
 */
function NativeNotificationRouter() {
  const router = useRouter();
  const { session, isLoading } = useSession();
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!response || isLoading || !session) return;

    // The same response is re-delivered on every render; act on it once.
    const id = response.notification.request.identifier;
    if (handled.current === id) return;

    const link = deepLinkOf(response);
    if (!link) return;

    handled.current = id;
    router.push(link as Href);
  }, [response, session, isLoading, router]);

  return null;
}
