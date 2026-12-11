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
 * The most ids that may go into one `.in('col', ids)` filter.
 *
 * PostgREST puts such a filter in the query string, so the whole id list
 * travels in the request line. Kong refuses a request line over roughly 8 KB,
 * and a UUID costs 37 bytes there, which puts the ceiling at about 205 ids.
 * Measured against the running stack: 205 ids returned 200, 210 returned
 * `414 URI Too Long`.
 *
 * That ceiling was reached by ordinary use. The patient list fetched balances
 * for every patient it had loaded, so a clinic with around 207 active patients
 * got a 414 — and because the failure is an error rather than a short answer,
 * the screen rendered its error state instead of a list. The app simply
 * stopped working at a patient count a modest practice reaches.
 *
 * 100 leaves room for the `select=` list and a long table name in the same
 * URL, and keeps the number of requests small: PostgREST's own `max_rows` is
 * 1000, so a chunked fetch is at most ten requests.
 */
const MAX_IDS_PER_FILTER = 100;

/**
 * Run a query that filters on a list of ids, split into chunks small enough to
 * survive the URL limit, and concatenate the results.
 *
 * Callers pass the query for one chunk, so each one keeps its own column list
 * and table:
 *
 *     const rows = await selectByIds(ids, (chunk) =>
 *       supabase.from('patient_balances').select('patient_id, balance_due')
 *         .in('patient_id', chunk),
 *     );
 *
 * The chunks go out together rather than one after another: there are at most
 * ten, and a patient list that waits for ten round trips in sequence feels
 * broken even when it works.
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
