/**
 * Admin settings: work schedules, roles and package definitions
 * (docs/02-MOBILE.md § 3.11).
 *
 * Every mutation here is admin-only at the database level. The screens hide
 * them from other roles as a courtesy; RLS is what actually refuses the write.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Role } from '@/features/auth/session';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

/**
 * RLS filters rows instead of raising, so an UPDATE a role is not allowed to
 * make touches zero rows and still comes back successful. Admin writes go
 * through here so a refused change is reported as a failure rather than a
 * silent no-op.
 */
function assertChanged(rows: unknown[] | null, message: string): void {
  if (!rows || rows.length === 0) {
    throw new Error(message);
  }
}

// ---------------------------------------------------------------------------
// Work schedules
// ---------------------------------------------------------------------------

export type WorkSchedule = {
  id: string;
  therapistId: string;
  /** 0 = Sunday … 6 = Saturday, matching Postgres `extract(dow)`. */
  weekday: number;
  startsAt: string;
  endsAt: string;
};

export function useWorkSchedules() {
  return useQuery({
    queryKey: ['work-schedules'],
    queryFn: async (): Promise<WorkSchedule[]> => {
      const { data, error } = await supabase
        .from('work_schedules')
        .select('id, therapist_id, weekday, starts_at, ends_at')
        .order('weekday');

      if (error) throw error;
      return (data ?? []).map((row) => ({
        id: row.id,
        therapistId: row.therapist_id,
        weekday: row.weekday,
        // Postgres returns `09:00:00`; the UI only ever shows HH:MM.
        startsAt: row.starts_at.slice(0, 5),
        endsAt: row.ends_at.slice(0, 5),
      }));
    },
  });
}

/**
 * One schedule row per therapist and weekday — the table's unique constraint
 * says so — which makes an upsert the natural write.
 */
export function useSaveWorkSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      clinicId: string;
      therapistId: string;
      weekday: number;
      startsAt: string;
      endsAt: string;
    }) => {
      const { error } = await supabase.from('work_schedules').upsert(
        {
          clinic_id: input.clinicId,
          therapist_id: input.therapistId,
          weekday: input.weekday,
          starts_at: input.startsAt,
          ends_at: input.endsAt,
        },
        { onConflict: 'therapist_id,weekday' },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['work-schedules'] });
      // Planned hours and overtime both derive from the schedule.
      void queryClient.invalidateQueries({ queryKey: ['team-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['therapist-week'] });
    },
  });
}

export function useDeleteWorkSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase
        .from('work_schedules')
        .delete()
        .eq('id', id)
        .select('id');
      if (error) throw error;
      assertChanged(data, 'Çalışma planı kaldırılamadı: bu işlem için yetkiniz yok.');
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['work-schedules'] });
      void queryClient.invalidateQueries({ queryKey: ['team-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['therapist-week'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Roles and access
// ---------------------------------------------------------------------------

export type TeamProfile = {
  id: string;
  fullName: string;
  title: string | null;
  role: Role;
  employmentType: 'full_time' | 'part_time';
  isActive: boolean;
};

export function useTeamProfiles() {
  return useQuery({
    queryKey: ['team-profiles'],
    queryFn: async (): Promise<TeamProfile[]> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, title, role, employment_type, is_active')
        .order('full_name');

      if (error) throw error;
      return (data ?? []).map((row) => ({
        id: row.id,
        fullName: row.full_name,
        title: row.title,
        role: row.role as Role,
        employmentType: row.employment_type as TeamProfile['employmentType'],
        isActive: row.is_active,
      }));
    },
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      id: string;
      role?: Role;
      employmentType?: TeamProfile['employmentType'];
      isActive?: boolean;
    }) => {
      const { data, error } = await supabase
        .from('profiles')
        .update({
          ...(input.role !== undefined ? { role: input.role } : {}),
          ...(input.employmentType !== undefined ? { employment_type: input.employmentType } : {}),
          ...(input.isActive !== undefined ? { is_active: input.isActive } : {}),
        })
        .eq('id', input.id)
        .select('id');
      if (error) throw error;
      assertChanged(data, 'Profil güncellenemedi: bu değişiklik için yetkiniz yok.');
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['team-profiles'] });
      void queryClient.invalidateQueries({ queryKey: ['therapists'] });
      void queryClient.invalidateQueries({ queryKey: ['team-overview'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Package definitions
// ---------------------------------------------------------------------------

export function useSavePackageDefinition() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      /** Set when editing; omitted when creating. */
      id?: string;
      clinicId: string;
      name: string;
      sessionCount: number;
      price: number;
    }) => {
      const payload = {
        clinic_id: input.clinicId,
        name: input.name.trim(),
        session_count: input.sessionCount,
        price: input.price,
      };

      if (input.id) {
        const { data, error } = await supabase
          .from('package_definitions')
          .update(payload)
          .eq('id', input.id)
          .select('id');
        if (error) throw error;
        assertChanged(data, 'Paket güncellenemedi: bu değişiklik için yetkiniz yok.');
        return;
      }

      const { error } = await supabase.from('package_definitions').insert(payload);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.packageDefinitions });
    },
  });
}

/**
 * Definitions are retired rather than deleted: packages already sold keep
 * pointing at them.
 */
export function useRetirePackageDefinition() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase
        .from('package_definitions')
        .update({ is_active: false })
        .eq('id', id)
        .select('id');
      if (error) throw error;
      assertChanged(data, 'Paket satıştan kaldırılamadı: bu işlem için yetkiniz yok.');
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.packageDefinitions });
    },
  });
}
