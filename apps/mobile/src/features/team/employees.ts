/**
 * Team management — inviting a colleague, and retiring one (docs/04).
 *
 * Both writes go through edge functions rather than PostgREST, because both
 * need the service role: one creates an auth user and sends an invitation,
 * the other bans a sign-in. Neither key nor capability belongs on a device, so
 * the client's job here is to collect the form and report the answer.
 *
 * Reads are ordinary queries — RLS already limits `profiles` to the caller's
 * own clinic.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FunctionsHttpError } from '@supabase/supabase-js';
import type { Role } from '@/features/auth/session';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

export type EmployeeStatus = 'active' | 'invited' | 'inactive';

export type Employee = {
  id: string;
  fullName: string;
  title: string | null;
  role: Role;
  employmentType: 'full_time' | 'part_time';
  isActive: boolean;
  invitedAt: string | null;
  activatedAt: string | null;
  deactivatedAt: string | null;
  status: EmployeeStatus;
};

export type ScheduleRow = { weekday: number; startsAt: string; endsAt: string };

export type NewEmployee = {
  fullName: string;
  email: string;
  role: Role;
  title: string;
  employmentType: Employee['employmentType'];
  schedule: ScheduleRow[];
};

/**
 * An edge function reports a refusal as a non-2xx response, which the client
 * surfaces as a FunctionsHttpError with the body unread. The Turkish message
 * the function wrote is the useful part, so it is dug out here rather than
 * replaced with a generic one.
 */
async function invoke<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(name, { body });

  if (error) {
    if (error instanceof FunctionsHttpError) {
      const payload = (await error.context.json().catch(() => null)) as { error?: string } | null;
      throw new Error(payload?.error ?? 'İşlem tamamlanamadı.');
    }
    throw new Error('Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.');
  }

  if (!data) throw new Error('İşlem tamamlanamadı.');
  return data;
}

function toStatus(row: { is_active: boolean; activated_at: string | null }): EmployeeStatus {
  if (!row.is_active) return 'inactive';
  // Active but never signed in: the invitation is still outstanding.
  return row.activated_at ? 'active' : 'invited';
}

export function useEmployees() {
  return useQuery({
    queryKey: queryKeys.employees,
    queryFn: async (): Promise<Employee[]> => {
      const { data, error } = await supabase
        .from('profiles')
        .select(
          'id, full_name, title, role, employment_type, is_active, invited_at, activated_at, deactivated_at',
        )
        .order('full_name');

      if (error) throw error;

      return (data ?? []).map((row) => ({
        id: row.id,
        fullName: row.full_name,
        title: row.title,
        role: row.role as Role,
        employmentType: row.employment_type as Employee['employmentType'],
        isActive: row.is_active,
        invitedAt: row.invited_at,
        activatedAt: row.activated_at,
        deactivatedAt: row.deactivated_at,
        status: toStatus(row),
      }));
    },
  });
}

export function useEmployee(id: string) {
  const employees = useEmployees();
  return {
    ...employees,
    data: employees.data?.find((employee) => employee.id === id) ?? null,
  };
}

export function useInviteEmployee() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: NewEmployee) =>
      invoke<{ profile_id: string; resent: boolean }>('invite-employee', {
        full_name: input.fullName,
        email: input.email,
        role: input.role,
        title: input.title,
        employment_type: input.employmentType,
        // A receptionist or admin has no therapy schedule; the server ignores
        // one rather than treating it as an error.
        schedule: input.schedule.map((row) => ({
          weekday: row.weekday,
          starts_at: row.startsAt,
          ends_at: row.endsAt,
        })),
      }),
    onSuccess: invalidateTeam(queryClient),
  });
}

/**
 * Sends the invitation again for someone who never accepted the first one.
 *
 * Only the profile is sent: the address lives in the auth system, and the
 * server refuses the call outright if that invitation is no longer open.
 */
export function useResendInvite() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (profileId: string) =>
      invoke<{ resent: boolean }>('invite-employee', { profile_id: profileId }),
    onSuccess: invalidateTeam(queryClient),
  });
}

/**
 * Addresses for the team list. `profiles` does not store them — auth.users
 * owns the address and two copies would drift — so an admin-only function
 * reads them back.
 */
export function useEmployeeEmails() {
  return useQuery({
    queryKey: queryKeys.employeeEmails,
    queryFn: async (): Promise<Map<string, string>> => {
      const { data, error } = await supabase.rpc('employee_emails');
      if (error) throw error;
      return new Map((data ?? []).map((row) => [row.profile_id, row.email]));
    },
    staleTime: 5 * 60 * 1000,
  });
}

export function useSetEmployeeStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: { profileId: string; active: boolean }) =>
      invoke<{ future_appointments: number }>('set-employee-status', {
        profile_id: input.profileId,
        active: input.active,
      }),
    onSuccess: invalidateTeam(queryClient),
  });
}

function invalidateTeam(queryClient: ReturnType<typeof useQueryClient>) {
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.employees });
    void queryClient.invalidateQueries({ queryKey: ['team-profiles'] });
    void queryClient.invalidateQueries({ queryKey: ['therapists'] });
    void queryClient.invalidateQueries({ queryKey: ['team-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['work-schedules'] });
  };
}

/**
 * What a retired account still holds (docs/04 § 3.3).
 *
 * The screen tells the manager that nothing was deleted; these are the numbers
 * that back the claim up.
 */
export type RecordSummary = {
  appointmentActions: number;
  paymentRecords: number;
  sessionNotes: number;
  startedAt: string | null;
  endedAt: string | null;
  lastSignInAt: string | null;
};

export function useEmployeeRecordSummary(profileId: string) {
  return useQuery({
    queryKey: queryKeys.employeeRecords(profileId),
    enabled: profileId.length > 0,
    queryFn: async (): Promise<RecordSummary | null> => {
      const { data, error } = await supabase.rpc('employee_record_summary', {
        p_profile_id: profileId,
      });
      if (error) throw error;

      const row = data?.[0];
      if (!row) return null;

      return {
        appointmentActions: row.appointment_actions,
        paymentRecords: row.payment_records,
        sessionNotes: row.session_notes,
        startedAt: row.started_at,
        endedAt: row.ended_at,
        lastSignInAt: row.last_sign_in_at,
      };
    },
  });
}

// ---------------------------------------------------------------------------
// Reassigning the work a retiring therapist leaves behind
//
// Deactivating does not cancel anything: those patients still have an
// appointment, and cancelling them silently would be the app deciding
// something the clinic has to decide.
// ---------------------------------------------------------------------------

export type FutureAppointment = {
  id: string;
  patientName: string;
  startsAt: string;
  endsAt: string;
  roomLabel: string;
};

export function useFutureAppointments(therapistId: string) {
  return useQuery({
    queryKey: queryKeys.futureAppointments(therapistId),
    enabled: therapistId.length > 0,
    queryFn: async (): Promise<FutureAppointment[]> => {
      const { data, error } = await supabase
        .from('appointments')
        .select(
          'id, starts_at, ends_at, patient:patients ( full_name ), room:rooms ( sort_order, floor:floors ( sort_order ) )',
        )
        .eq('therapist_id', therapistId)
        .gt('starts_at', new Date().toISOString())
        .neq('status', 'cancelled')
        .order('starts_at');

      if (error) throw error;

      return (data ?? []).map((row) => ({
        id: row.id,
        patientName: row.patient?.full_name ?? '—',
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        roomLabel: `K${row.room?.floor?.sort_order ?? 0}·S${row.room?.sort_order ?? 0}`,
      }));
    },
  });
}

export function useReassignAppointment(therapistId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: { appointmentId: string; therapistId: string }) => {
      const { data, error } = await supabase
        .from('appointments')
        .update({ therapist_id: input.therapistId })
        .eq('id', input.appointmentId)
        .select('id');

      if (error) {
        // The exclusion constraint speaks in Postgres; the manager needs to
        // hear which of the two problems it is.
        throw new Error(
          error.code === '23P01'
            ? 'Seçilen terapistin o saatte başka bir seansı var.'
            : 'Randevu taşınamadı. Tekrar deneyin.',
        );
      }

      if (!data || data.length === 0) {
        throw new Error('Randevu taşınamadı: bu değişiklik için yetkiniz yok.');
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.futureAppointments(therapistId) });
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
      void queryClient.invalidateQueries({ queryKey: ['team-overview'] });
    },
  });
}
