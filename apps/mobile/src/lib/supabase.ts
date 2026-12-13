/**
 * Supabase client — connects to the self-hosted instance located in Türkiye.
 *
 * Schema types live in `src/lib/database.types.ts` and are regenerated whenever
 * the migrations change:
 *   npx supabase gen types typescript --local > apps/mobile/src/lib/database.types.ts
 */
import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import { createClient, type PostgrestError } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { env } from './env';
import { secureStorage } from './secure-storage';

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

/**
 * The most ids that may go into one `.in('col', ids)` filter. PostgREST puts the
 * list in the query string and Kong rejects request lines over ~8 KB (≈205
 * UUIDs at 37 bytes each); 100 leaves headroom for `select=` and the table name.
 */
const MAX_IDS_PER_FILTER = 100;

/**
 * Runs an id-filtered query in chunks that stay under the URL limit and
 * concatenates the results. The chunks are sent in parallel.
 *
 *     const rows = await selectByIds(ids, (chunk) =>
 *       supabase.from('patient_balances').select('patient_id, balance_due')
 *         .in('patient_id', chunk),
 *     );
 */
export async function selectByIds<T>(
  ids: string[],
  queryChunk: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>,
): Promise<T[]> {
  if (ids.length === 0) return [];

  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += MAX_IDS_PER_FILTER) {
    chunks.push(ids.slice(i, i + MAX_IDS_PER_FILTER));
  }

  const results = await Promise.all(chunks.map((chunk) => queryChunk(chunk)));

  const rows: T[] = [];
  for (const result of results) {
    if (result.error) throw result.error;
    rows.push(...(result.data ?? []));
  }
  return rows;
}
