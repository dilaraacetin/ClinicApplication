import { useMutation } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

/**
 * Email + password sign-in. Accounts are created by the admin; there is no
 * self-service sign-up (supabase/config.toml: `enable_signup = false`).
 */
export function useSignIn() {
  return useMutation({
    mutationFn: async ({ email, password }: { email: string; password: string }) => {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) {
        // Supabase messages are English and leak whether the address exists.
        // The user gets one neutral sentence instead.
        throw new Error('E-posta veya şifre hatalı.');
      }
    },
  });
}
