/**
 * PIN quick sign-in for a shared clinic device.
 *
 * A therapist between two patients should not have to type a full password on
 * a tablet at the desk, but the device is shared, so the app cannot simply stay
 * signed in either. The compromise:
 *
 *  - Signing out normally wipes everything. Signing out with a PIN registered
 *    keeps ONLY the refresh token, in the keychain, behind the PIN.
 *  - The PIN is never stored. What is stored is SHA-256(salt + PIN) plus the
 *    random salt, so reading the keychain does not reveal it.
 *  - After five wrong attempts the token is destroyed, which turns a six-digit
 *    secret into something worth having: an attacker with the device gets five
 *    tries out of a million, not unlimited ones.
 *
 * A PIN is a convenience over the password, not a replacement for it — the
 * token it unlocks still expires, and the server still decides what the account
 * may do.
 */
import * as Crypto from 'expo-crypto';
import { secureStorage } from './secure-storage';

const TOKEN_KEY = 'klinik.quick.token';
const HASH_KEY = 'klinik.quick.hash';
const SALT_KEY = 'klinik.quick.salt';
const EMAIL_KEY = 'klinik.quick.email';
const ATTEMPTS_KEY = 'klinik.quick.attempts';

export const PIN_LENGTH = 6;
export const MAX_ATTEMPTS = 5;

export type QuickLogin = {
  /** Shown on the PIN screen so it is obvious whose session is behind it. */
  email: string;
  remainingAttempts: number;
};

async function hashPin(pin: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
}

/** The registration that survives a sign-out, or null if there is none. */
export async function readQuickLogin(): Promise<QuickLogin | null> {
  const [token, hash, email, attempts] = await Promise.all([
    secureStorage.getItem(TOKEN_KEY),
    secureStorage.getItem(HASH_KEY),
    secureStorage.getItem(EMAIL_KEY),
    secureStorage.getItem(ATTEMPTS_KEY),
  ]);

  if (!token || !hash || !email) return null;

  const used = attempts ? Number.parseInt(attempts, 10) : 0;
  return { email, remainingAttempts: Math.max(0, MAX_ATTEMPTS - used) };
}

/** True once a PIN exists, whether or not a token is currently parked. */
export async function hasPin(): Promise<boolean> {
  return (await secureStorage.getItem(HASH_KEY)) != null;
}

/**
 * Registers a PIN for this device. Called from Settings while signed in, so
 * the refresh token is available to park at the same time.
 */
export async function registerPin(pin: string, email: string, refreshToken: string) {
  const salt = Crypto.randomUUID();
  const hash = await hashPin(pin, salt);

  await Promise.all([
    secureStorage.setItem(SALT_KEY, salt),
    secureStorage.setItem(HASH_KEY, hash),
    secureStorage.setItem(EMAIL_KEY, email),
    secureStorage.setItem(TOKEN_KEY, refreshToken),
    secureStorage.setItem(ATTEMPTS_KEY, '0'),
  ]);
}

/**
 * Keeps the PIN and re-parks a fresh token. Called on sign-out: the token
 * stored at registration time may be weeks old, and a refresh token that has
 * already been rotated would unlock nothing.
 */
export async function parkToken(refreshToken: string): Promise<boolean> {
  if (!(await hasPin())) return false;
  await Promise.all([
    secureStorage.setItem(TOKEN_KEY, refreshToken),
    secureStorage.setItem(ATTEMPTS_KEY, '0'),
  ]);
  return true;
}

/** Removes the PIN, the token and the attempt count. */
export async function clearQuickLogin() {
  await Promise.all([
    secureStorage.removeItem(TOKEN_KEY),
    secureStorage.removeItem(HASH_KEY),
    secureStorage.removeItem(SALT_KEY),
    secureStorage.removeItem(EMAIL_KEY),
    secureStorage.removeItem(ATTEMPTS_KEY),
  ]);
}

export type PinResult =
  { ok: true; refreshToken: string } | { ok: false; remainingAttempts: number };

/**
 * Checks a PIN and, when it matches, hands back the parked refresh token.
 *
 * The attempt counter is written BEFORE the comparison, so killing the app
 * mid-guess costs an attempt rather than resetting the count.
 */
export async function verifyPin(pin: string): Promise<PinResult> {
  const [token, hash, salt, attempts] = await Promise.all([
    secureStorage.getItem(TOKEN_KEY),
    secureStorage.getItem(HASH_KEY),
    secureStorage.getItem(SALT_KEY),
    secureStorage.getItem(ATTEMPTS_KEY),
  ]);

  if (!token || !hash || !salt) {
    await clearQuickLogin();
    return { ok: false, remainingAttempts: 0 };
  }

  const used = (attempts ? Number.parseInt(attempts, 10) : 0) + 1;
  await secureStorage.setItem(ATTEMPTS_KEY, String(used));

  if ((await hashPin(pin, salt)) === hash) {
    await secureStorage.setItem(ATTEMPTS_KEY, '0');
    return { ok: true, refreshToken: token };
  }

  const remaining = MAX_ATTEMPTS - used;
  if (remaining <= 0) {
    // Out of tries: the parked session is destroyed and the password is the
    // only way back in.
    await clearQuickLogin();
    return { ok: false, remainingAttempts: 0 };
  }

  return { ok: false, remainingAttempts: remaining };
}

/**
 * The address to prefill on the login screen — "Bu cihazı hatırla". Only the
 * address; a remembered password would defeat the point of asking for one.
 */
const REMEMBERED_EMAIL_KEY = 'klinik.remembered.email';

export async function readRememberedEmail(): Promise<string | null> {
  return secureStorage.getItem(REMEMBERED_EMAIL_KEY);
}

export async function rememberEmail(email: string | null) {
  if (email) {
    await secureStorage.setItem(REMEMBERED_EMAIL_KEY, email);
  } else {
    await secureStorage.removeItem(REMEMBERED_EMAIL_KEY);
  }
}
