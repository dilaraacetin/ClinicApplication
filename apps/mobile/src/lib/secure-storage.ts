/**
 * Keychain-backed storage for Supabase session tokens; KVKK requires tokens to
 * be stored securely on the device. expo-secure-store caps a value at ~2 KB and
 * a session can exceed that, so values are chunked with the count in a
 * separate key.
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const CHUNK_SIZE = 1800;

const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const chunkKey = (key: string, index: number) => `${key}.${index}`;
const countKey = (key: string) => `${key}.count`;

/** Web is development-only; there is no device keychain there. */
const isWeb = Platform.OS === 'web';

async function getItem(key: string): Promise<string | null> {
  if (isWeb) return globalThis.localStorage?.getItem(key) ?? null;

  const rawCount = await SecureStore.getItemAsync(countKey(key), options);
  if (rawCount == null) {
    // Older records written without chunking must still be readable.
    return SecureStore.getItemAsync(key, options);
  }
  const count = Number.parseInt(rawCount, 10);
  if (!Number.isFinite(count) || count <= 0) return null;

  const parts = await Promise.all(
    Array.from({ length: count }, (_, i) => SecureStore.getItemAsync(chunkKey(key, i), options)),
  );
  // A missing chunk means a corrupt record: drop the session and ask for a new login.
  if (parts.some((part) => part == null)) return null;
  return parts.join('');
}

async function setItem(key: string, value: string): Promise<void> {
  if (isWeb) {
    globalThis.localStorage?.setItem(key, value);
    return;
  }

  await removeItem(key);

  const chunks: string[] = [];
  for (let i = 0; i < value.length; i += CHUNK_SIZE) {
    chunks.push(value.slice(i, i + CHUNK_SIZE));
  }

  await Promise.all(
    chunks.map((chunk, i) => SecureStore.setItemAsync(chunkKey(key, i), chunk, options)),
  );
  await SecureStore.setItemAsync(countKey(key), String(chunks.length), options);
}

async function removeItem(key: string): Promise<void> {
  if (isWeb) {
    globalThis.localStorage?.removeItem(key);
    return;
  }

  const rawCount = await SecureStore.getItemAsync(countKey(key), options);
  const count = rawCount ? Number.parseInt(rawCount, 10) : 0;
  const deletions: Promise<void>[] = [
    SecureStore.deleteItemAsync(key, options),
    SecureStore.deleteItemAsync(countKey(key), options),
  ];
  for (let i = 0; i < count; i += 1) {
    deletions.push(SecureStore.deleteItemAsync(chunkKey(key, i), options));
  }
  await Promise.all(deletions);
}

export const secureStorage = { getItem, setItem, removeItem };
