/**
 * Environment variables. They must point at the self-hosted Supabase instance in
 * Türkiye; data is never sent to an instance hosted abroad.
 */
import Constants from 'expo-constants';

function read(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`${name} is not set. Create apps/mobile/.env from .env.example.`);
  }
  return value;
}

export const env = {
  get supabaseUrl(): string {
    return read('EXPO_PUBLIC_SUPABASE_URL', process.env.EXPO_PUBLIC_SUPABASE_URL);
  },
  get supabaseAnonKey(): string {
    return read('EXPO_PUBLIC_SUPABASE_ANON_KEY', process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
  },
  /** Lets screens show a meaningful warning when configuration is missing. */
  get isConfigured(): boolean {
    return Boolean(
      process.env.EXPO_PUBLIC_SUPABASE_URL && process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    );
  },
  appVersion: Constants.expoConfig?.version ?? '0.0.0',
};
