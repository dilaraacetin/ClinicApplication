/**
 * The SMS admin screen's data (docs/01-BACKEND.md § 6).
 *
 * Three separate questions, deliberately: what went out, how much of the
 * allowance is left, and whose account is paying for it. The third never
 * returns a password — `clinic_sms_status` is a different function from the
 * one the sender uses, and only the sender's is allowed to decrypt.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

export type SmsLogEntry = {
  id: number;
  kind: 'reminder' | 'cancellation';
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  phoneMasked: string;
  message: string;
  provider: string | null;
  error: string | null;
  sentAt: string;
  /** What the network said afterwards; null until a report comes back. */
  deliveryStatus: 'waiting' | 'delivered' | 'undelivered' | null;
  deliveryDetail: string | null;
};

export function useSmsLogs() {
  return useQuery({
    queryKey: queryKeys.smsLogs,
    queryFn: async (): Promise<SmsLogEntry[]> => {
      const { data, error } = await supabase
        .from('sms_logs')
        .select(
          'id, kind, status, phone_masked, message, provider, error, sent_at, delivery_status, delivery_detail',
        )
        .order('sent_at', { ascending: false })
        .limit(50);

      if (error) throw error;

      return (data ?? []).map((row) => ({
        id: row.id,
        kind: row.kind as SmsLogEntry['kind'],
        status: row.status as SmsLogEntry['status'],
        phoneMasked: row.phone_masked,
        message: row.message,
        provider: row.provider,
        error: row.error,
        sentAt: row.sent_at,
        deliveryStatus: row.delivery_status as SmsLogEntry['deliveryStatus'],
        deliveryDetail: row.delivery_detail,
      }));
    },
  });
}

export type SmsUsage = {
  usedToday: number;
  usedMonth: number;
  dailyLimit: number;
  monthlyLimit: number;
};

export function useSmsUsage() {
  return useQuery({
    queryKey: queryKeys.smsUsage,
    queryFn: async (): Promise<SmsUsage | null> => {
      const { data, error } = await supabase.rpc('my_sms_usage');
      if (error) throw error;

      const row = data?.[0];
      if (!row) return null;
      return {
        usedToday: row.used_today,
        usedMonth: row.used_month,
        dailyLimit: row.daily_limit,
        monthlyLimit: row.monthly_limit,
      };
    },
  });
}

export type SmsAccount = {
  configured: boolean;
  provider: string | null;
  username: string | null;
  sender: string | null;
  updatedAt: string | null;
};

/** Everything about the clinic's own account except the password. */
export function useSmsAccount() {
  return useQuery({
    queryKey: queryKeys.smsAccount,
    queryFn: async (): Promise<SmsAccount> => {
      const { data, error } = await supabase.rpc('clinic_sms_status');
      if (error) throw error;

      const row = data?.[0];
      return {
        configured: row?.configured ?? false,
        provider: row?.provider ?? null,
        username: row?.username ?? null,
        sender: row?.sender ?? null,
        updatedAt: row?.updated_at ?? null,
      };
    },
  });
}

export function useSaveSmsAccount() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      provider: 'netgsm' | 'iletimerkezi';
      username: string;
      password: string;
      sender: string;
    }) => {
      const { error } = await supabase.rpc('set_clinic_sms_credentials', {
        p_provider: input.provider,
        p_username: input.username,
        p_password: input.password,
        p_sender: input.sender,
      });
      // The function's own messages are already in Turkish and say which field
      // is wrong, so they are better than anything generic written here.
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.smsAccount });
    },
  });
}

export function useClearSmsAccount() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('clear_clinic_sms_credentials');
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.smsAccount });
    },
  });
}
