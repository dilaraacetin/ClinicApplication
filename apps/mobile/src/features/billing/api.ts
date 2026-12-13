/**
 * Packages and payments. The balance is never stored: it is
 * `price − sum(payments)`, derived by the `patient_balances` view.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

export type Payment = {
  id: string;
  amount: number;
  paidAt: string;
  method: 'cash' | 'card' | 'transfer';
  receivedByName: string | null;
};

export type PatientPackage = {
  id: string;
  name: string;
  totalSessions: number;
  usedSessions: number;
  price: number;
  purchasedAt: string;
  status: 'active' | 'completed' | 'cancelled';
  payments: Payment[];
  /** price − sum(payments) for this package alone. */
  balanceDue: number;
};

type PackageRow = {
  id: string;
  total_sessions: number;
  used_sessions: number;
  price: number;
  purchased_at: string;
  status: string;
  definition: { name: string } | null;
  payments: {
    id: string;
    amount: number;
    paid_at: string;
    method: string;
    received_by_profile: { full_name: string } | null;
  }[];
};

export function usePatientPackages(patientId: string) {
  return useQuery({
    queryKey: queryKeys.packages(patientId),
    queryFn: async (): Promise<PatientPackage[]> => {
      const { data, error } = await supabase
        .from('patient_packages')
        .select(
          `
          id, total_sessions, used_sessions, price, purchased_at, status,
          definition:package_definitions ( name ),
          payments ( id, amount, paid_at, method, received_by_profile:profiles ( full_name ) )
        `,
        )
        .eq('patient_id', patientId)
        .order('purchased_at', { ascending: false });

      if (error) throw error;

      return (data as unknown as PackageRow[]).map((row) => {
        const payments: Payment[] = row.payments
          .map((payment) => ({
            id: payment.id,
            amount: Number(payment.amount),
            paidAt: payment.paid_at,
            method: payment.method as Payment['method'],
            receivedByName: payment.received_by_profile?.full_name ?? null,
          }))
          .sort((a, b) => b.paidAt.localeCompare(a.paidAt));

        const paid = payments.reduce((sum, payment) => sum + payment.amount, 0);

        return {
          id: row.id,
          name: row.definition?.name ?? 'Paket',
          totalSessions: row.total_sessions,
          usedSessions: row.used_sessions,
          price: Number(row.price),
          purchasedAt: row.purchased_at,
          status: row.status as PatientPackage['status'],
          payments,
          balanceDue: Number(row.price) - paid,
        };
      });
    },
    enabled: Boolean(patientId),
  });
}

export function usePackageDefinitions() {
  return useQuery({
    queryKey: queryKeys.packageDefinitions,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('package_definitions')
        .select('id, name, session_count, price')
        .eq('is_active', true)
        .order('session_count');

      if (error) throw error;
      return data;
    },
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * A payment larger than the package it pays for; the database refuses it with
 * SQLSTATE 23514 and the sheet shows a formatted message.
 */
export class PaymentExceedsPackageError extends Error {
  constructor() {
    super('Ödeme paket tutarını aşıyor.');
    this.name = 'PaymentExceedsPackageError';
  }
}

/** Payments can be partial; each one is a row of its own. */
export function useRecordPayment(patientId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      clinicId: string;
      patientPackageId: string;
      amount: number;
      method: Payment['method'];
      receivedBy: string;
      /**
       * Generated when the sheet opens, so every attempt at one payment,
       * including the automatic retry, carries the same value.
       */
      idempotencyKey: string;
    }) => {
      const { error } = await supabase.from('payments').insert({
        clinic_id: input.clinicId,
        patient_package_id: input.patientPackageId,
        amount: input.amount,
        method: input.method,
        received_by: input.receivedBy,
        idempotency_key: input.idempotencyKey,
      });

      if (!error) return;

      /*
       * Mutations retry once (lib/query-client.ts). If the INSERT landed and only
       * the response was lost, the retry hits the unique index on the key; that
       * means the payment is already recorded, so treat it as success.
       */
      if (error.code === '23505' && error.message.includes('payments_idempotency_key')) {
        return;
      }

      if (error.code === '23514') throw new PaymentExceedsPackageError();

      throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.packages(patientId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.patient(patientId) });
      void queryClient.invalidateQueries({ queryKey: ['patients'] });
      void queryClient.invalidateQueries({ queryKey: ['day-summary'] });
    },
  });
}

/** Selling a package copies the definition's values, so later edits do not rewrite history. */
export function useSellPackage(patientId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      clinicId: string;
      packageDefinitionId: string;
      totalSessions: number;
      price: number;
    }) => {
      const { error } = await supabase.from('patient_packages').insert({
        clinic_id: input.clinicId,
        patient_id: patientId,
        package_definition_id: input.packageDefinitionId,
        total_sessions: input.totalSessions,
        price: input.price,
      });

      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.packages(patientId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.patient(patientId) });
      void queryClient.invalidateQueries({ queryKey: ['patients'] });
    },
  });
}
