/** Reports, admin only: revenue, outstanding balances, sales and sessions delivered. */
import { useQuery } from '@tanstack/react-query';
import { toDateKey } from '@/lib/dates';
import { supabase } from '@/lib/supabase';

export type RevenueSummary = {
  collected: number;
  paymentCount: number;
  /** Clinic-wide and as of now, not scoped to the period. */
  outstanding: number;
  outstandingPatients: number;
  packagesSold: number;
  packagesValue: number;
  sessionsDelivered: number;
  newPatients: number;
};

/*
 * Both RPCs raise 42501 for non-admins. The screen calls these hooks before its
 * role check (hooks cannot be conditional), so `enabled` keeps a non-admin from
 * firing requests that can only fail.
 */
export function useRevenueSummary(from: Date, to: Date, options?: { enabled?: boolean }) {
  const fromKey = toDateKey(from);
  const toKey = toDateKey(to);

  return useQuery({
    enabled: options?.enabled ?? true,
    queryKey: ['revenue-summary', fromKey, toKey],
    queryFn: async (): Promise<RevenueSummary> => {
      const { data, error } = await supabase.rpc('get_revenue_summary', {
        p_from: fromKey,
        p_to: toKey,
      });
      if (error) throw error;

      const row = Array.isArray(data) ? data[0] : data;
      return {
        collected: Number(row?.collected ?? 0),
        paymentCount: row?.payment_count ?? 0,
        outstanding: Number(row?.outstanding ?? 0),
        outstandingPatients: row?.outstanding_patients ?? 0,
        packagesSold: row?.packages_sold ?? 0,
        packagesValue: Number(row?.packages_value ?? 0),
        sessionsDelivered: row?.sessions_delivered ?? 0,
        newPatients: row?.new_patients ?? 0,
      };
    },
  });
}

export type MonthlyRevenue = {
  month: string;
  collected: number;
  sessionsDelivered: number;
};

export function useMonthlyRevenue(months = 6, options?: { enabled?: boolean }) {
  return useQuery({
    enabled: options?.enabled ?? true,
    queryKey: ['monthly-revenue', months],
    queryFn: async (): Promise<MonthlyRevenue[]> => {
      const { data, error } = await supabase.rpc('get_monthly_revenue', { p_months: months });
      if (error) throw error;

      return (data ?? []).map((row) => ({
        month: row.month,
        collected: Number(row.collected),
        sessionsDelivered: row.sessions_delivered,
      }));
    },
  });
}
