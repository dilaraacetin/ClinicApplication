/**
 * Push registration and routing. A push carries only a generic sentence and a
 * route, never patient data, because it passes through Apple's and Google's
 * servers; the screen fetches the details. Push is optional: without permission,
 * an EAS project or a real device, registration does nothing.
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
 * Show notifications that arrive while the app is open. Skipped on web, where
 * this would throw at import time.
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
 * Asks the OS for permission, then stores the token. Returns false whenever
 * registration cannot happen; the caller carries on without push either way.
 */
export async function registerForPush(): Promise<boolean> {
  await rememberAsked();

  // Simulators and Expo Go (SDK 53+) cannot receive remote notifications.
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

  // Conflict on the token, so a device handed to a colleague follows the
  // account now signed in on it.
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
 * Drops this device's token on sign-out, so the next person on a shared tablet
 * does not receive the previous account's pushes.
 */
export async function unregisterPush(): Promise<void> {
  const token = await secureStorage.getItem(TOKEN_KEY);
  if (!token) return;

  // Best effort. RLS allows the delete only while the session is alive, so this
  // must run before signOut.
  await supabase.from('device_tokens').delete().eq('expo_push_token', token);
  await secureStorage.removeItem(TOKEN_KEY);
}

/** The route a notification wants opened, or null if it carries none. */
export function deepLinkOf(response: Notifications.NotificationResponse | null): string | null {
  const data = response?.notification.request.content.data as
    { deep_link?: string | null } | undefined;
  return data?.deep_link ?? null;
}
