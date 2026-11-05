import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MAX_ATTEMPTS,
  clearQuickLogin,
  readQuickLogin,
  readRememberedEmail,
  rememberEmail,
  verifyPin,
} from '@/lib/quick-login';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

/**
 * Email + password sign-in. Accounts are created by the admin; there is no
 * self-service sign-up (supabase/config.toml: `enable_signup = false`).
 */
export function useSignIn() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      email,
      password,
      remember,
    }: {
      email: string;
      password: string;
      remember: boolean;
    }) => {
      const address = email.trim().toLowerCase();
      const { error } = await supabase.auth.signInWithPassword({ email: address, password });

      if (error) {
        // Supabase messages are English and leak whether the address exists.
        // The user gets one neutral sentence instead.
        throw new Error('E-posta veya şifre hatalı.');
      }

      // "Bu cihazı hatırla" only ever remembers the address.
      await rememberEmail(remember ? address : null);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.rememberedEmail });
    },
  });
}

/** The address "Bu cihazı hatırla" kept from the last successful sign-in. */
export function useRememberedEmail() {
  return useQuery({
    queryKey: queryKeys.rememberedEmail,
    queryFn: async () => (await readRememberedEmail()) ?? '',
    // The login screen renders before this resolves; a stale value is worse
    // than none, so it is always refetched.
    staleTime: 0,
  });
}

/** Whether this device has a PIN registered, and for whom. */
export function useQuickLogin() {
  return useQuery({
    queryKey: queryKeys.quickLogin,
    queryFn: async () => await readQuickLogin(),
  });
}

export class PinError extends Error {
  constructor(
    message: string,
    /** 0 means the parked session was destroyed; the password is the way back. */
    readonly remainingAttempts: number,
  ) {
    super(message);
    this.name = 'PinError';
  }
}

/** Signs in with the PIN by reviving the refresh token parked behind it. */
export function usePinSignIn() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (pin: string) => {
      const result = await verifyPin(pin);

      if (!result.ok) {
        throw new PinError(
          result.remainingAttempts > 0
            ? `PIN hatalı. ${result.remainingAttempts} deneme hakkınız kaldı.`
            : `PIN ${MAX_ATTEMPTS} kez hatalı girildi. Şifrenizle giriş yapın.`,
          result.remainingAttempts,
        );
      }

      const { error } = await supabase.auth.refreshSession({
        refresh_token: result.refreshToken,
      });

      if (error) {
        // The parked token has expired or been revoked elsewhere. Clearing it
        // is what keeps the PIN screen from offering a door that cannot open.
        await clearQuickLogin();
        throw new PinError('Hızlı giriş süresi dolmuş. Şifrenizle giriş yapın.', 0);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.quickLogin });
    },
  });
}

/**
 * Password reset. Supabase deliberately answers the same way whether or not
 * the address exists, and so does this — the screen must not become a way to
 * find out who works at the clinic.
 */
export function useResetPassword() {
  return useMutation({
    mutationFn: async (email: string) => {
      await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase());
    },
  });
}
