import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useSession } from '@/features/auth/session';
import { deepLinkOf } from './push';

/**
 * Web has no push to follow, and `useLastNotificationResponse` is not available
 * there — so the hook lives in a child that is simply never rendered.
 */
export function NotificationRouter() {
  if (Platform.OS === 'web') return null;
  return <NativeNotificationRouter />;
}

/**
 * Takes the app to whatever a tapped push was about (docs/05 § 3).
 *
 * `useLastNotificationResponse` also returns the notification that launched a
 * cold start, which is the case that is easy to miss: the app was not running,
 * so there was no listener to hear the tap.
 *
 * Routing waits for a session. A push that arrives while signed out would
 * otherwise send the route guard and this component in opposite directions.
 */
function NativeNotificationRouter() {
  const router = useRouter();
  const { session, isLoading } = useSession();
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!response || isLoading || !session) return;

    // The same response is re-delivered on every render; acting once is the
    // difference between opening a screen and opening it repeatedly.
    const id = response.notification.request.identifier;
    if (handled.current === id) return;

    const link = deepLinkOf(response);
    if (!link) return;

    handled.current = id;
    router.push(link as Href);
  }, [response, session, isLoading, router]);

  return null;
}
