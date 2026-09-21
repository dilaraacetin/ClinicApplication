/** Dashboard and day-summary figures — one RPC instead of four queries. */
import { useQuery } from '@tanstack/react-query';
import { toDateKey } from '@/lib/dates';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

export type DaySummary = {
  sessionCount: number;
  completedCount: number;
  cancelledCount: number;
  endingPackagePatients: number;
  pendingPaymentTotal: number;
  pendingPaymentPatients: number;
};

export function useDaySummary(date: Date) {
  const key = toDateKey(date);

  return useQuery({
    queryKey: queryKeys.daySummary(key),
    queryFn: async (): Promise<DaySummary> => {
      const { data, error } = await supabase.rpc('get_day_summary', { p_date: key });
      if (error) throw error;

      // The function returns a single row.
      const row = Array.isArray(data) ? data[0] : data;
      return {
        sessionCount: row?.session_count ?? 0,
        completedCount: row?.completed_count ?? 0,
        cancelledCount: row?.cancelled_count ?? 0,
        endingPackagePatients: row?.ending_package_patients ?? 0,
        pendingPaymentTotal: Number(row?.pending_payment_total ?? 0),
        pendingPaymentPatients: row?.pending_payment_patients ?? 0,
      };
    },
  });
}
