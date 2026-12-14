import * as Crypto from 'expo-crypto';
import {
  MAX_ATTEMPTS,
  hasPin,
  parkToken,
  readQuickLogin,
  readRememberedEmail,
  registerPin,
  rememberEmail,
  verifyPin,
} from '../quick-login';
import { secureStorage } from '../secure-storage';

const mockStore = new Map<string, string>();

jest.mock('../secure-storage', () => ({
  secureStorage: {
    getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStore.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStore.delete(key);
    }),
  },
}));

// The app's tsconfig has no Node types, so the slice of node:crypto used here is typed locally.
type NodeCrypto = {
  createHash(algorithm: 'sha256'): { update(data: string): { digest(encoding: 'hex'): string } };
  randomUUID(): string;
};

jest.mock('expo-crypto', () => {
  const nodeCrypto = jest.requireActual<NodeCrypto>('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digestStringAsync: jest.fn(async (_algorithm: string, data: string) =>
      nodeCrypto.createHash('sha256').update(data).digest('hex'),
    ),
    randomUUID: jest.fn(() => nodeCrypto.randomUUID()),
  };
});

const ATTEMPTS_KEY = 'klinik.quick.attempts';
const TOKEN_KEY = 'klinik.quick.token';
const HASH_KEY = 'klinik.quick.hash';
const SALT_KEY = 'klinik.quick.salt';

const PIN = '482915';
const WRONG_PIN = '000000';
const EMAIL = 'ayse@klinik.test';
const TOKEN = 'refresh-token-1';

const setItem = jest.mocked(secureStorage.setItem);

function attemptWrites(): string[] {
  return setItem.mock.calls.filter(([key]) => key === ATTEMPTS_KEY).map(([, value]) => value);
}

beforeEach(() => {
  mockStore.clear();
  jest.clearAllMocks();
});

describe('registerPin and verifyPin', () => {
  it('returns the parked token for the right PIN and resets the counter', async () => {
    await registerPin(PIN, EMAIL, TOKEN);
    await verifyPin(WRONG_PIN);

    await expect(verifyPin(PIN)).resolves.toEqual({ ok: true, refreshToken: TOKEN });
    expect(mockStore.get(ATTEMPTS_KEY)).toBe('0');
    await expect(readQuickLogin()).resolves.toEqual({
      email: EMAIL,
      remainingAttempts: MAX_ATTEMPTS,
    });
  });

  it('counts down the remaining attempts on each wrong PIN', async () => {
    await registerPin(PIN, EMAIL, TOKEN);

    const remaining: number[] = [];
    for (let i = 0; i < MAX_ATTEMPTS - 1; i += 1) {
      const result = await verifyPin(WRONG_PIN);
      if (result.ok) throw new Error('a wrong PIN was accepted');
      remaining.push(result.remainingAttempts);
    }

    expect(remaining).toEqual([4, 3, 2, 1]);
    await expect(readQuickLogin()).resolves.toEqual({ email: EMAIL, remainingAttempts: 1 });
  });

  it('wipes the registration on the fifth wrong PIN', async () => {
    await registerPin(PIN, EMAIL, TOKEN);
    for (let i = 0; i < MAX_ATTEMPTS - 1; i += 1) await verifyPin(WRONG_PIN);

    await expect(verifyPin(WRONG_PIN)).resolves.toEqual({ ok: false, remainingAttempts: 0 });
    await expect(readQuickLogin()).resolves.toBeNull();
    await expect(hasPin()).resolves.toBe(false);
    expect(mockStore.size).toBe(0);

    // The right PIN is of no use once the token is gone.
    await expect(verifyPin(PIN)).resolves.toEqual({ ok: false, remainingAttempts: 0 });
  });

  it('writes the incremented counter before comparing, even for the right PIN', async () => {
    await registerPin(PIN, EMAIL, TOKEN);
    await verifyPin(WRONG_PIN);
    await verifyPin(WRONG_PIN);
    jest.clearAllMocks();

    await expect(verifyPin(PIN)).resolves.toMatchObject({ ok: true });

    expect(attemptWrites()).toEqual(['3', '0']);
    const increment = setItem.mock.calls.findIndex(([k, v]) => k === ATTEMPTS_KEY && v === '3');
    const digest = jest.mocked(Crypto.digestStringAsync).mock.invocationCallOrder[0];
    expect(setItem.mock.invocationCallOrder[increment]).toBeLessThan(digest!);
  });

  it.each([TOKEN_KEY, HASH_KEY, SALT_KEY])(
    'fails closed and clears the rest when %s is missing',
    async (missingKey) => {
      await registerPin(PIN, EMAIL, TOKEN);
      mockStore.delete(missingKey);

      await expect(verifyPin(PIN)).resolves.toEqual({ ok: false, remainingAttempts: 0 });
      expect(mockStore.size).toBe(0);
    },
  );

  it('treats a used-up counter as locked, even if the wipe never ran', async () => {
    await registerPin(PIN, EMAIL, TOKEN);
    mockStore.set(ATTEMPTS_KEY, String(MAX_ATTEMPTS));
    jest.clearAllMocks();

    await expect(readQuickLogin()).resolves.toMatchObject({ remainingAttempts: 0 });
    await expect(verifyPin(PIN)).resolves.toEqual({ ok: false, remainingAttempts: 0 });
    expect(mockStore.size).toBe(0);
    expect(Crypto.digestStringAsync).not.toHaveBeenCalled();
  });

  it('fails closed when nothing is registered', async () => {
    await expect(verifyPin(PIN)).resolves.toEqual({ ok: false, remainingAttempts: 0 });
    expect(setItem).not.toHaveBeenCalled();
  });

  it('never stores the PIN in plain text', async () => {
    await registerPin(PIN, EMAIL, TOKEN);

    expect([...mockStore.values()]).not.toContain(PIN);
    expect(mockStore.get(HASH_KEY)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('salts the hash, so the same PIN registered twice hashes differently', async () => {
    await registerPin(PIN, EMAIL, TOKEN);
    const firstHash = mockStore.get(HASH_KEY);
    await registerPin(PIN, EMAIL, TOKEN);

    expect(mockStore.get(HASH_KEY)).not.toBe(firstHash);
    await expect(verifyPin(PIN)).resolves.toMatchObject({ ok: true });
  });
});

describe('parkToken', () => {
  it('returns false and writes nothing when no PIN is registered', async () => {
    await expect(parkToken('refresh-token-2')).resolves.toBe(false);
    expect(setItem).not.toHaveBeenCalled();
    expect(mockStore.size).toBe(0);
  });

  it('replaces the token and resets the counter when a PIN exists', async () => {
    await registerPin(PIN, EMAIL, TOKEN);
    await verifyPin(WRONG_PIN);

    await expect(parkToken('refresh-token-2')).resolves.toBe(true);
    expect(mockStore.get(TOKEN_KEY)).toBe('refresh-token-2');
    expect(mockStore.get(ATTEMPTS_KEY)).toBe('0');
    await expect(verifyPin(PIN)).resolves.toEqual({ ok: true, refreshToken: 'refresh-token-2' });
  });
});

describe('rememberEmail', () => {
  it('stores the address and removes it when given null', async () => {
    await rememberEmail(EMAIL);
    await expect(readRememberedEmail()).resolves.toBe(EMAIL);

    await rememberEmail(null);
    await expect(readRememberedEmail()).resolves.toBeNull();
    expect(mockStore.size).toBe(0);
  });
});
