/**
 * Team and overtime — admin only.
 *
 * The module is visible to admins alone, but that is a UI decision; the data is
 * closed off by RLS, which gives therapists their own rows and receptionists
 * none at all (docs/01-BACKEND.md § 3).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toDateKey, weekStart } from '@/lib/dates';
import { queryKeys } from '@/lib/query-keys';
import { selectByIds, supabase } from '@/lib/supabase';

export type TeamMember = {
  therapistId: string;
  fullName: string;
  title: string | null;
  employmentType: 'full_time' | 'part_time';
  todaySessions: number;
  todayCancelled: number;
  /** Set while the therapist is mid-session. */
  currentPatientName: string | null;
  currentRoomLabel: string | null;
  nextStartsAt: string | null;
  nextRoomLabel: string | null;
  /** Today's shift, `null` on a day off. Drives "Mesai 12:30'da başlıyor". */
  shiftStartsAt: string | null;
  shiftEndsAt: string | null;
  plannedMinutes: number;
  workedMinutes: number;
  pendingOvertimeMinutes: number;
};

export function useTeamOverview(date: Date) {
  const week = toDateKey(weekStart(date));

  return useQuery({
    queryKey: ['team-overview', week],
    queryFn: async (): Promise<TeamMember[]> => {
      const { data, error } = await supabase.rpc('get_team_overview', {
        p_week_start: week,
      });
      if (error) throw error;

      return (data ?? []).map((row) => ({
        therapistId: row.therapist_id,
        fullName: row.full_name,
        title: row.title,
        employmentType: row.employment_type as TeamMember['employmentType'],
        todaySessions: row.today_sessions,
        todayCancelled: row.today_cancelled,
        currentPatientName: row.current_patient_name,
        currentRoomLabel: row.current_room_label,
        nextStartsAt: row.next_starts_at,
        nextRoomLabel: row.next_room_label,
        // Postgres hands back `13:00:00`; the UI only ever shows HH:MM.
        shiftStartsAt: row.shift_starts_at?.slice(0, 5) ?? null,
        shiftEndsAt: row.shift_ends_at?.slice(0, 5) ?? null,
        plannedMinutes: row.planned_minutes,
        workedMinutes: row.worked_minutes,
        pendingOvertimeMinutes: row.pending_overtime_minutes,
      }));
    },
  });
}

export type TherapistDay = {
  day: string;
  plannedMinutes: number;
  workedMinutes: number;
  overtimeMinutes: number;
  sessionCount: number;
};

/**
 * Count of overtime records awaiting approval, for the badge on the panel's
 * "Ekip & mesai" tile (docs/02-MOBILE.md § 3.2). RLS already hides these from
 * non-admins, and the tile itself is admin-only.
 */
export function usePendingOvertimeCount() {
  return useQuery({
    queryKey: queryKeys.pendingOvertime(),
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase
        .from('overtime_records')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export function useTherapistWeek(therapistId: string, date: Date) {
  const week = toDateKey(weekStart(date));

  return useQuery({
    queryKey: ['therapist-week', therapistId, week],
    queryFn: async (): Promise<TherapistDay[]> => {
      const { data, error } = await supabase.rpc('get_therapist_week', {
        p_therapist_id: therapistId,
        p_week_start: week,
      });
      if (error) throw error;

      return (data ?? []).map((row) => ({
        day: row.day,
        plannedMinutes: row.planned_minutes,
        workedMinutes: row.worked_minutes,
        overtimeMinutes: row.overtime_minutes,
        sessionCount: row.session_count,
      }));
    },
    enabled: Boolean(therapistId),
  });
}

export type OvertimeRecord = {
  id: string;
  workDate: string;
  minutes: number;
  description: string | null;
  status: 'pending' | 'approved' | 'rejected';
  approvedByName: string | null;
  approvedAt: string | null;
  /** Start and end of the session that produced the record, when there is one. */
  sessionStartsAt: string | null;
  sessionEndsAt: string | null;
};

type OvertimeRow = {
  id: string;
  work_date: string;
  minutes: number;
  description: string | null;
  status: string;
  approved_at: string | null;
  approver: { full_name: string } | null;
  source: { starts_at: string; ends_at: string } | null;
};

export function useTherapistOvertime(therapistId: string) {
  return useQuery({
    queryKey: ['overtime', therapistId],
    queryFn: async (): Promise<OvertimeRecord[]> => {
      // overtime_records points at profiles twice (therapist_id and
      // approved_by), so the approver relationship has to be named.
      const { data, error } = await supabase
        .from('overtime_records')
        .select(
          `
          id, work_date, minutes, description, status, approved_at,
          approver:profiles!overtime_records_approved_by_fkey ( full_name ),
          source:appointments ( starts_at, ends_at )
        `,
        )
        .eq('therapist_id', therapistId)
        .order('work_date', { ascending: false });

      if (error) throw error;

      return (data as unknown as OvertimeRow[]).map((row) => ({
        id: row.id,
        workDate: row.work_date,
        minutes: row.minutes,
        description: row.description,
        status: row.status as OvertimeRecord['status'],
        approvedByName: row.approver?.full_name ?? null,
        approvedAt: row.approved_at,
        sessionStartsAt: row.source?.starts_at ?? null,
        sessionEndsAt: row.source?.ends_at ?? null,
      }));
    },
    enabled: Boolean(therapistId),
  });
}

/** Approval and rejection both go through the RPC; the database stamps who and when. */
export function useApproveOvertime(therapistId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, approved }: { id: string; approved: boolean }) => {
      const { error } = await supabase.rpc('approve_overtime', {
        p_overtime_id: id,
        p_approved: approved,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['overtime', therapistId] });
      void queryClient.invalidateQueries({ queryKey: ['team-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['therapist-week', therapistId] });
    },
  });
}

/** The patients a therapist is currently responsible for — their detail screen's last card. */
export type TherapistPatient = {
  id: string;
  fullName: string;
  diagnosis: string | null;
  usedSessions: number;
  totalSessions: number;
  remainingSessions: number;
};

export function useTherapistPatients(therapistId: string) {
  return useQuery({
    queryKey: ['therapist-patients', therapistId],
    queryFn: async (): Promise<TherapistPatient[]> => {
      const { data, error } = await supabase
        .from('patients')
        .select('id, full_name, diagnosis')
        .eq('primary_therapist_id', therapistId)
        .eq('is_active', true)
        .order('full_name');

      if (error) throw error;
      const rows = data ?? [];
      if (rows.length === 0) return [];

      // Balances live in a view, which PostgREST cannot embed through a
      // foreign key, so they are fetched alongside and merged by patient id.
      // Chunked for the same reason as the patient list: the id list travels
      // in the URL, and a therapist carrying more than about 207 patients as
      // their primary made this request fail with 414. See selectByIds.
      const balances = await selectByIds<{
        patient_id: string | null;
        used_sessions: number | null;
        total_sessions: number | null;
        remaining_sessions: number | null;
      }>(
        rows.map((row) => row.id),
        (chunk) =>
          supabase
            .from('patient_balances')
            .select('patient_id, used_sessions, total_sessions, remaining_sessions')
            .in('patient_id', chunk),
      );

      const byPatient = new Map(balances.map((row) => [row.patient_id!, row]));

      return rows.map((row) => {
        const balance = byPatient.get(row.id);
        return {
          id: row.id,
          fullName: row.full_name,
          diagnosis: row.diagnosis,
          usedSessions: balance?.used_sessions ?? 0,
          totalSessions: balance?.total_sessions ?? 0,
          remainingSessions: balance?.remaining_sessions ?? 0,
        };
      });
    },
    enabled: Boolean(therapistId),
  });
}
