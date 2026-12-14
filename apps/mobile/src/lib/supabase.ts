/**
 * Supabase client — connects to the self-hosted instance located in Türkiye.
 *
 * Schema types live in `src/lib/database.types.ts` and are regenerated whenever
 * the migrations change:
 *   npx supabase gen types typescript --local > apps/mobile/src/lib/database.types.ts
 */
import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { env } from './env';
import { secureStorage } from './secure-storage';

export { selectByIds } from './select-by-ids';

export const supabase = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
  auth: {
    storage: secureStorage,
    autoRefreshToken: true,
    persistSession: true,
    // No URL-based session callback on mobile.
    detectSessionInUrl: false,
  },
});

// Refresh tokens while the app is in the foreground; pause in the background.
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    void supabase.auth.startAutoRefresh();
  } else {
    void supabase.auth.stopAutoRefresh();
  }
});
