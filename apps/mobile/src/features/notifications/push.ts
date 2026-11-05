/**
 * Push registration and routing (docs/05 § 3).
 *
 * What arrives in a push is a generic sentence and a route — never a patient's
 * name, because the message passes through Apple's and Google's servers. The
 * app's job on receiving one is therefore simply to open the right screen; the
 * detail is fetched from our own server once it gets there.
 *
 * Push is optional throughout. Permission refused, no EAS project configured,
 * a simulator, Expo Go — in every case registration quietly does nothing and
 * the notification centre still works (docs/05 § 4, criterion 5).
 */
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
// Named rather than through the namespace: expo-notifications re-exports this
// via `export *`, which eslint's namespace rule cannot follow.
import { AndroidImportance } from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { secureStorage } from '@/lib/secure-storage';
import { supabase } from '@/lib/supabase';

/** The token this device last registered, so sign-out can remove exactly it. */
const TOKEN_KEY = 'klinik.push.token';
/** Whether the person has already been asked, so they are not asked again. */
const ASKED_KEY = 'klinik.push.asked';

/**
 * A notification arriving while the app is open belongs in the tray too.
 *
 * Skipped on web, which has no notification tray to put it in — and where
 * throwing here would take the whole app down, since this runs at import time.
 */
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

export async function hasBeenAsked(): Promise<boolean> {
  return (await secureStorage.getItem(ASKED_KEY)) === '1';
}

export async function rememberAsked(): Promise<void> {
  await secureStorage.setItem(ASKED_KEY, '1');
}

/**
 * Asks the OS, then stores the token.
 *
 * Returns false for every reason registration cannot happen — refused, no
 * hardware, no project id — because the caller treats them all the same way:
 * carry on without push.
 */
export async function registerForPush(): Promise<boolean> {
  await rememberAsked();

  // A simulator has no push hardware, and Expo Go on SDK 53+ cannot receive
  // remote notifications at all. Neither is an error worth reporting.
  if (!Device.isDevice) return false;

  const id = projectId();
  if (!id) return false;

  const existing = await Notifications.getPermissionsAsync();
  const granted =
    existing.granted ||
    (existing.canAskAgain && (await Notifications.requestPermissionsAsync()).granted);

  if (!granted) return false;

  if (Platform.OS === 'android') {
    // Android needs a channel before anything is delivered.
    await Notifications.setNotificationChannelAsync('default', {
      name: 'KlinikApp',
      importance: AndroidImportance.DEFAULT,
      lightColor: '#2A9D8F',
    });
  }

  let token: string;
  try {
    token = (await Notifications.getExpoPushTokenAsync({ projectId: id })).data;
  } catch {
    return false;
  }

  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return false;

  // The token is unique, and a device handed to a new colleague must follow
  // the account signed in on it — so the conflict target is the token itself.
  const { error } = await supabase.from('device_tokens').upsert(
    {
      user_id: userId,
      expo_push_token: token,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: 'expo_push_token' },
  );

  if (error) return false;

  await secureStorage.setItem(TOKEN_KEY, token);
  return true;
}

/**
 * Drops this device's token on sign-out.
 *
 * Without it the next person to sign in on the same tablet would keep getting
 * the previous account's pushes (docs/05 § 4, criterion 6).
 */
export async function unregisterPush(): Promise<void> {
  const token = await secureStorage.getItem(TOKEN_KEY);
  if (!token) return;

  // Best effort: RLS deletes it only while the session is still alive, which is
  // why this runs before signOut.
  await supabase.from('device_tokens').delete().eq('expo_push_token', token);
  await secureStorage.removeItem(TOKEN_KEY);
}

/** The route a notification wants opened, or null if it carries none. */
export function deepLinkOf(response: Notifications.NotificationResponse | null): string | null {
  const data = response?.notification.request.content.data as
    { deep_link?: string | null } | undefined;
  return data?.deep_link ?? null;
}
