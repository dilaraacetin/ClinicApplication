/**
 * Reports — admin only.
 *
 * The screen answers the owner's four questions: what came in, what is still
 * owed, what was sold, what was done. Both RPCs are `security invoker`, so a
 * therapist calling them would see only their own rows; the screen is gated on
 * the admin role as well.
 */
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
 * `enabled` exists because the rule now lives in the database.
 *
 * get_revenue_summary and get_monthly_revenue raise 42501 for anyone who is
 * not an admin (finding B13-e). The screen already refuses to render for other
 * roles, but it calls these hooks before it checks — hooks cannot be
 * conditional — so a therapist opening /reports by deep link would fire two
 * requests that can only fail. Passing the role in stops that at the source.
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
