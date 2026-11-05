/**
 * Patient timeline and measurements (docs/03-TIMELINE-PDF.md).
 *
 * The whole clinical history arrives in one call, already in date order, so
 * the screen does not stitch six queries together and get the ordering subtly
 * wrong. Events are heterogeneous, so each carries its own payload shape.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

export type MeasurementKind = 'weight' | 'height' | 'pain_score' | 'lumbar_flexion';

export type MeasurementItem = {
  kind: MeasurementKind;
  value: number;
  unit: string;
};

export type TimelineEvent =
  | { type: 'registered'; occurredAt: string; id: string }
  | { type: 'assessment'; occurredAt: string; id: string; fieldCount: number }
  | {
      type: 'package_purchased';
      occurredAt: string;
      id: string;
      name: string;
      totalSessions: number;
      price: number;
    }
  | {
      type: 'session_completed';
      occurredAt: string;
      id: string;
      sessionNumber: number;
      therapistName: string;
      roomLabel: string | null;
      subjective: string;
      plan: string;
      isSubstitute: boolean;
      appointmentId: string;
    }
  | { type: 'measurement'; occurredAt: string; id: string; items: MeasurementItem[] }
  | {
      type: 'cancelled' | 'no_show';
      occurredAt: string;
      id: string;
      therapistName: string;
      roomLabel: string | null;
      reason: string | null;
    };

type RawEvent = {
  event_type: string;
  occurred_at: string;
  entity_id: string | null;
  payload: Record<string, unknown>;
};

function toEvent(row: RawEvent, index: number): TimelineEvent {
  const payload = row.payload ?? {};
  // A grouped measurement has no single row behind it, so it falls back to a
  // key built from its position — stable for a given response.
  const id = row.entity_id ?? `${row.event_type}-${row.occurred_at}-${index}`;
  const base = { occurredAt: row.occurred_at, id };

  switch (row.event_type) {
    case 'assessment':
      return { ...base, type: 'assessment', fieldCount: Number(payload.field_count ?? 0) };
    case 'package_purchased':
      return {
        ...base,
        type: 'package_purchased',
        name: String(payload.name ?? 'Paket'),
        totalSessions: Number(payload.total_sessions ?? 0),
        price: Number(payload.price ?? 0),
      };
    case 'session_completed':
      return {
        ...base,
        type: 'session_completed',
        sessionNumber: Number(payload.session_number ?? 0),
        therapistName: String(payload.therapist_name ?? '—'),
        roomLabel: (payload.room_label as string | null) ?? null,
        subjective: String(payload.subjective ?? ''),
        plan: String(payload.plan ?? ''),
        isSubstitute: Boolean(payload.is_substitute),
        appointmentId: String(payload.appointment_id ?? ''),
      };
    case 'measurement':
      return {
        ...base,
        type: 'measurement',
        items: ((payload.items as MeasurementItem[] | undefined) ?? []).map((item) => ({
          kind: item.kind,
          value: Number(item.value),
          unit: item.unit,
        })),
      };
    case 'cancelled':
    case 'no_show':
      return {
        ...base,
        type: row.event_type,
        therapistName: String(payload.therapist_name ?? '—'),
        roomLabel: (payload.room_label as string | null) ?? null,
        reason: (payload.reason as string | null) ?? null,
      };
    default:
      return { ...base, type: 'registered' };
  }
}

export function usePatientTimeline(patientId: string) {
  return useQuery({
    queryKey: queryKeys.timeline(patientId),
    queryFn: async (): Promise<TimelineEvent[]> => {
      const { data, error } = await supabase.rpc('get_patient_timeline', {
        p_patient_id: patientId,
      });
      if (error) throw error;
      return ((data ?? []) as RawEvent[]).map(toEvent);
    },
    enabled: Boolean(patientId),
  });
}

/**
 * Opening the timeline is its own kind of access: it shows the patient's whole
 * history at once, so it is audited separately from the detail screen.
 */
export function useLogTimelineView(patientId: string) {
  return useQuery({
    queryKey: ['timeline-view', patientId],
    queryFn: async () => {
      await supabase.rpc('log_patient_timeline_view', { p_patient_id: patientId });
      return true;
    },
    enabled: Boolean(patientId),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
}

/** The raw measurement rows, for the chart and the PDF's measurement table. */
export function usePatientMeasurements(patientId: string) {
  return useQuery({
    queryKey: queryKeys.measurements(patientId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('patient_measurements')
        .select('id, measured_at, kind, value, unit, note')
        .eq('patient_id', patientId)
        .order('measured_at');

      if (error) throw error;
      return (data ?? []).map((row) => ({
        id: row.id,
        measuredAt: row.measured_at,
        kind: row.kind as MeasurementKind,
        value: Number(row.value),
        unit: row.unit,
        note: row.note,
      }));
    },
    enabled: Boolean(patientId),
  });
}

export const measurementUnits: Record<MeasurementKind, string> = {
  weight: 'kg',
  height: 'cm',
  pain_score: '0-10',
  lumbar_flexion: 'derece',
};

/** What the unit reads as beside a value — "4 / 10", not "4 0-10". */
export const measurementUnitSuffix: Record<MeasurementKind, string> = {
  weight: 'kg',
  height: 'cm',
  pain_score: '/ 10',
  lumbar_flexion: '°',
};

export const measurementLabels: Record<MeasurementKind, string> = {
  weight: 'Kilo',
  height: 'Boy',
  pain_score: 'Ağrı skoru',
  lumbar_flexion: 'Lomber fleksiyon',
};

/** Column headings in the printed measurement table. */
export const measurementColumns: Record<MeasurementKind, string> = {
  weight: 'KİLO',
  height: 'BOY',
  pain_score: 'AĞRI (VAS)',
  lumbar_flexion: 'LOMBER FLEKSİYON',
};

/** For weight and pain a fall is improvement; for flexion a rise is. */
export const measurementImprovesWhenLower: Record<MeasurementKind, boolean> = {
  weight: true,
  height: false,
  pain_score: true,
  lumbar_flexion: false,
};

export function useAddMeasurement(patientId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      clinicId: string;
      recordedBy: string;
      kind: MeasurementKind;
      value: number;
      measuredAt: Date;
    }) => {
      const { error } = await supabase.from('patient_measurements').insert({
        clinic_id: input.clinicId,
        patient_id: patientId,
        recorded_by: input.recordedBy,
        kind: input.kind,
        // The unit follows the kind; the database rejects a mismatch anyway.
        unit: measurementUnits[input.kind],
        value: input.value,
        measured_at: input.measuredAt.toISOString(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.timeline(patientId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.measurements(patientId) });
    },
  });
}
