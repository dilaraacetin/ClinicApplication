/** Appointments — calendar, dashboard and the new-appointment form. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PostgrestError } from '@supabase/supabase-js';
import { dayRange, toDateKey } from '@/lib/dates';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

export type AppointmentStatus = 'planned' | 'in_progress' | 'completed' | 'cancelled' | 'no_show';

export type Appointment = {
  id: string;
  patientId: string;
  patientName: string;
  diagnosis: string | null;
  therapistId: string;
  therapistName: string;
  roomId: string;
  roomLabel: string;
  floorId: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  cancelledReason: string | null;
};

// `appointments` has two foreign keys to `profiles` (therapist_id and
// created_by), so the therapist relationship must be named explicitly —
// otherwise PostgREST refuses the embed as ambiguous (PGRST201).
// Note: this string is sent verbatim as the `select` parameter, so it cannot
// carry comments of its own.
const SELECT = `
  id, patient_id, therapist_id, room_id, starts_at, ends_at, status, cancelled_reason,
  patient:patients ( full_name, diagnosis ),
  therapist:profiles!appointments_therapist_id_fkey ( full_name ),
  room:rooms ( floor_id, sort_order, floor:floors ( sort_order ) )
`;

type AppointmentRow = {
  id: string;
  patient_id: string;
  therapist_id: string;
  room_id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  cancelled_reason: string | null;
  patient: { full_name: string; diagnosis: string | null } | null;
  therapist: { full_name: string } | null;
  room: { floor_id: string; sort_order: number; floor: { sort_order: number } | null } | null;
};

function toAppointment(row: AppointmentRow): Appointment {
  const floorNo = row.room?.floor?.sort_order ?? 0;
  const roomNo = row.room?.sort_order ?? 0;
  return {
    id: row.id,
    patientId: row.patient_id,
    patientName: row.patient?.full_name ?? '—',
    diagnosis: row.patient?.diagnosis ?? null,
    therapistId: row.therapist_id,
    therapistName: row.therapist?.full_name ?? '—',
    roomId: row.room_id,
    roomLabel: `K${floorNo}·S${roomNo}`,
    floorId: row.room?.floor_id ?? '',
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status as AppointmentStatus,
    cancelledReason: row.cancelled_reason,
  };
}

/** Every appointment on the given day, ordered by start time. */
export function useDayAppointments(date: Date) {
  const key = toDateKey(date);
  return useQuery({
    queryKey: queryKeys.appointments(key),
    queryFn: async (): Promise<Appointment[]> => {
      const { start, end } = dayRange(date);
      const { data, error } = await supabase
        .from('appointments')
        .select(SELECT)
        .gte('starts_at', start)
        .lt('starts_at', end)
        // Two appointments can start at the same second, in different rooms.
        // Without a tiebreak the order of those rows is undefined, so the
        // "current session" the dashboard picks could change between refetches.
        .order('starts_at')
        .order('id');

      if (error) throw error;
      return (data as unknown as AppointmentRow[]).map(toAppointment);
    },
  });
}

export function usePatientAppointments(patientId: string) {
  return useQuery({
    queryKey: ['patient', patientId, 'appointments'],
    queryFn: async (): Promise<Appointment[]> => {
      const { data, error } = await supabase
        .from('appointments')
        .select(SELECT)
        .eq('patient_id', patientId)
        .order('starts_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(50);

      if (error) throw error;
      return (data as unknown as AppointmentRow[]).map(toAppointment);
    },
    enabled: Boolean(patientId),
  });
}

export type NewAppointment = {
  clinicId: string;
  patientId: string;
  therapistId: string;
  roomId: string;
  startsAt: Date;
  durationMinutes: number;
  createdBy: string;
};

/**
 * The database rejects overlaps with an exclusion constraint (SQLSTATE 23P01).
 * That raw error is turned into the sentence the user sees on the form.
 */
export class AppointmentConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppointmentConflictError';
  }
}

function isConflict(error: PostgrestError): boolean {
  return error.code === '23P01';
}

export function useCreateAppointment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: NewAppointment): Promise<Appointment> => {
      const endsAt = new Date(input.startsAt.getTime() + input.durationMinutes * 60_000);

      const { data, error } = await supabase
        .from('appointments')
        .insert({
          clinic_id: input.clinicId,
          patient_id: input.patientId,
          therapist_id: input.therapistId,
          room_id: input.roomId,
          starts_at: input.startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          created_by: input.createdBy,
        })
        .select(SELECT)
        .single();

      if (error) {
        if (isConflict(error)) {
          throw new AppointmentConflictError('Bu salon veya terapist seçilen saatte dolu.');
        }
        throw error;
      }
      return toAppointment(data as unknown as AppointmentRow);
    },
    onSuccess: (appointment) => {
      const key = toDateKey(new Date(appointment.startsAt));
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointments(key) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.daySummary(key) });
      void queryClient.invalidateQueries({ queryKey: ['patient', appointment.patientId] });
    },
  });
}

export function useCancelAppointment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      // Appointments are never deleted: a cancellation stays visible on the
      // calendar (docs/02-MOBILE.md § 3.4).
      const { error } = await supabase
        .from('appointments')
        .update({ status: 'cancelled', cancelled_reason: reason })
        .eq('id', id);

      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
      void queryClient.invalidateQueries({ queryKey: ['day-summary'] });
    },
  });
}

/** The appointment running right now, plus the next one — the dashboard's live card. */
export function liveStatus(appointments: Appointment[], now = new Date()) {
  const active = appointments.filter((a) => a.status !== 'cancelled');
  const current = active.filter((a) => new Date(a.startsAt) <= now && now < new Date(a.endsAt));
  const next = active.find((a) => new Date(a.startsAt) > now);
  return { current, next, inProgressCount: current.length };
}

export type SeriesSlot = {
  appointmentId: string | null;
  startsAt: string;
  created: boolean;
  reason: string | null;
};

/**
 * Recurring appointments ("every Tue/Thu at 10:00"). The RPC skips slots where
 * the room or therapist is busy and reports them, so one clash does not abort
 * the whole series (docs/01-BACKEND.md § 4).
 */
export function useCreateAppointmentSeries() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      patientId: string;
      therapistId: string;
      roomId: string;
      startDate: string;
      time: string;
      durationMinutes: number;
      /** 0 = Sunday … 6 = Saturday; empty means "just the start date". */
      weekdays: number[];
      occurrences: number;
    }): Promise<SeriesSlot[]> => {
      const { data, error } = await supabase.rpc('create_appointment_series', {
        p_patient_id: input.patientId,
        p_therapist_id: input.therapistId,
        p_room_id: input.roomId,
        p_start_date: input.startDate,
        p_time: input.time,
        p_duration_minutes: input.durationMinutes,
        p_weekdays: input.weekdays.length > 0 ? input.weekdays : undefined,
        p_occurrences: input.occurrences,
      });

      if (error) throw error;

      return (data ?? []).map((row) => ({
        appointmentId: row.appointment_id,
        startsAt: row.starts_at,
        created: row.created,
        reason: row.reason,
      }));
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
      void queryClient.invalidateQueries({ queryKey: ['day-summary'] });
    },
  });
}
