/**
 * Team management: inviting and retiring colleagues. Both writes go through edge
 * functions because they need the service role (creating an auth user, banning
 * a sign-in), which never belongs on a device. Reads are ordinary queries; RLS
 * limits `profiles` to the caller's clinic.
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
 * A non-2xx edge function response arrives as a FunctionsHttpError with the
 * body unread; the Turkish message in that body is surfaced to the user.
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
        // Ignored by the server for roles without a therapy schedule.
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
 * Re-sends an unaccepted invitation. Only the profile id is sent: the address
 * lives in auth, and the server refuses if the invitation is no longer open.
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
 * Email addresses for the team list, read via an admin-only function: auth.users
 * owns them and `profiles` keeps no copy that could drift.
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

/** What a retired account still holds; shown to confirm that nothing was deleted. */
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
// Reassigning a retiring therapist's future appointments. Deactivation cancels
// nothing; what happens to those appointments is the clinic's decision.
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
        // 23P01: the exclusion constraint found an overlapping session.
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
