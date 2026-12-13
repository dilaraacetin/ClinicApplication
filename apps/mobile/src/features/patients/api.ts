/** Patients — list, search, detail and the read-access audit call. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';
import { selectByIds, supabase } from '@/lib/supabase';

export type PatientListItem = {
  id: string;
  fullName: string;
  diagnosis: string | null;
  therapistName: string | null;
  remainingSessions: number;
  totalSessions: number;
  balanceDue: number;
};

export type Gender = 'female' | 'male' | 'other';

export type PatientDetail = PatientListItem & {
  phone: string | null;
  birthDate: string | null;
  gender: Gender | null;
  /** The patient asked not to be texted; reminders skip them. */
  smsOptOut: boolean;
  /** `2026-0184` — the clinic-issued number the printed report carries. */
  patientNo: string;
  registeredAt: string;
  therapistId: string | null;
  usedSessions: number;
  initialAssessment: Record<string, unknown> | null;
};

type PatientRow = {
  id: string;
  full_name: string;
  phone: string | null;
  birth_date: string | null;
  diagnosis: string | null;
  primary_therapist_id: string | null;
  initial_assessment: unknown;
  gender: Gender | null;
  sms_opt_out: boolean;
  patient_number: number;
  created_at: string;
  therapist: { id: string; full_name: string } | null;
};

type BalanceRow = {
  patient_id: string | null;
  remaining_sessions: number | null;
  total_sessions: number | null;
  used_sessions: number | null;
  balance_due: number | null;
};

const PATIENT_SELECT = `
  id, full_name, phone, birth_date, diagnosis, primary_therapist_id, initial_assessment,
  gender, sms_opt_out, patient_number, created_at,
  therapist:profiles ( id, full_name )
`;

/**
 * `2026-0184` — registration year plus the clinic-issued number. Mirrors the
 * database function so the client does not need another round trip.
 */
function displayPatientNo(row: Pick<PatientRow, 'created_at' | 'patient_number'>): string {
  return `${new Date(row.created_at).getFullYear()}-${String(row.patient_number).padStart(4, '0')}`;
}

/**
 * Balances live in a view, which PostgREST cannot embed through a foreign key,
 * so they are fetched separately (chunked, see selectByIds) and merged by id.
 */
async function fetchBalances(patientIds: string[]): Promise<Map<string, BalanceRow>> {
  const rows = await selectByIds<BalanceRow>(patientIds, (chunk) =>
    supabase
      .from('patient_balances')
      .select('patient_id, remaining_sessions, total_sessions, used_sessions, balance_due')
      .in('patient_id', chunk),
  );

  return new Map(rows.map((row) => [row.patient_id!, row]));
}

/** PostgREST's per-response cap; keep in step with `max_rows` in supabase/config.toml. */
const POSTGREST_MAX_ROWS = 1000;

export type PatientList = {
  patients: PatientListItem[];
  /**
   * More patients than one response can carry: filter chips, counts and sort
   * cover only the first POSTGREST_MAX_ROWS by name, and the screen must say so
   * (a silently short "Borçlu" list looks complete). Search still covers all.
   */
  truncated: boolean;
};

export function usePatients(search: string) {
  const term = search.trim();

  return useQuery({
    queryKey: queryKeys.patients(term),
    queryFn: async (): Promise<PatientList> => {
      let query = supabase
        .from('patients')
        .select(PATIENT_SELECT)
        .eq('is_active', true)
        .order('full_name');

      // Server-side search across name, phone and diagnosis.
      if (term.length > 0) {
        const pattern = `%${term}%`;
        query = query.or(
          `full_name.ilike.${pattern},phone.ilike.${pattern},diagnosis.ilike.${pattern}`,
        );
      }

      const { data, error } = await query;
      if (error) throw error;

      const rows = data as unknown as PatientRow[];
      const balances = await fetchBalances(rows.map((row) => row.id));

      return {
        // Exactly max_rows back means the server may have stopped early; the
        // "first 1000 shown" notice stays true either way.
        truncated: rows.length >= POSTGREST_MAX_ROWS,
        patients: rows.map((row) => {
          const balance = balances.get(row.id);
          return {
            id: row.id,
            fullName: row.full_name,
            diagnosis: row.diagnosis,
            therapistName: row.therapist?.full_name ?? null,
            remainingSessions: balance?.remaining_sessions ?? 0,
            totalSessions: balance?.total_sessions ?? 0,
            balanceDue: balance?.balance_due ?? 0,
          };
        }),
      };
    },
  });
}

export function usePatient(id: string) {
  return useQuery({
    queryKey: queryKeys.patient(id),
    queryFn: async (): Promise<PatientDetail> => {
      const { data, error } = await supabase
        .from('patients')
        .select(PATIENT_SELECT)
        .eq('id', id)
        .single();

      if (error) throw error;

      const row = data as unknown as PatientRow;
      const balance = (await fetchBalances([row.id])).get(row.id);

      return {
        id: row.id,
        fullName: row.full_name,
        phone: row.phone,
        birthDate: row.birth_date,
        gender: row.gender,
        smsOptOut: row.sms_opt_out,
        patientNo: displayPatientNo(row),
        registeredAt: row.created_at,
        diagnosis: row.diagnosis,
        therapistId: row.therapist?.id ?? row.primary_therapist_id,
        therapistName: row.therapist?.full_name ?? null,
        remainingSessions: balance?.remaining_sessions ?? 0,
        totalSessions: balance?.total_sessions ?? 0,
        usedSessions: balance?.used_sessions ?? 0,
        balanceDue: balance?.balance_due ?? 0,
        initialAssessment: (row.initial_assessment as Record<string, unknown> | null) ?? null,
      };
    },
    enabled: Boolean(id),
  });
}

/**
 * Logs that this user opened the patient's record (KVKK read audit). Failure
 * must never block the screen, so the error is swallowed.
 */
export function useLogPatientAccess(patientId: string) {
  return useQuery({
    queryKey: ['patient-access', patientId],
    queryFn: async () => {
      await supabase.rpc('log_patient_access', { p_patient_id: patientId });
      return true;
    },
    enabled: Boolean(patientId),
    retry: false,
    // One entry per screen opening, not per re-render.
    staleTime: Infinity,
    gcTime: 0,
  });
}

/**
 * Records "please do not text me". Not a clinical field, so any role that can
 * edit a patient may set it; the therapist is as likely to hear the request.
 */
export function useSetSmsOptOut(patientId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (optOut: boolean) => {
      const { data, error } = await supabase
        .from('patients')
        .update({ sms_opt_out: optOut })
        .eq('id', patientId)
        .select('id');

      if (error) throw error;
      // RLS filters rather than raising, so a refused update looks like success
      // until the row count is checked.
      if (!data || data.length === 0) {
        throw new Error('Tercih kaydedilemedi: bu değişiklik için yetkiniz yok.');
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patient(patientId) });
    },
  });
}

export type NewPatient = {
  clinicId: string;
  fullName: string;
  phone: string | null;
  diagnosis: string | null;
  primaryTherapistId: string | null;
  gender: Gender | null;
};

export function useCreatePatient() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: NewPatient): Promise<string> => {
      const { data, error } = await supabase
        .from('patients')
        .insert({
          clinic_id: input.clinicId,
          full_name: input.fullName,
          phone: input.phone,
          diagnosis: input.diagnosis,
          primary_therapist_id: input.primaryTherapistId,
          gender: input.gender,
        })
        .select('id')
        .single();

      if (error) throw error;
      return data.id;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['patients'] });
    },
  });
}

/**
 * Touches only the clinical columns, which is all a therapist may change (see
 * the patients_restrict_therapist_columns trigger).
 */
export function useUpdateAssessment(patientId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (assessment: Record<string, string>) => {
      // Blank fields are dropped rather than stored as empty strings.
      const cleaned = Object.fromEntries(
        Object.entries(assessment)
          .map(([key, value]): [string, string] => [key, value.trim()])
          .filter(([, value]) => value.length > 0),
      );

      const { error } = await supabase
        .from('patients')
        .update({ initial_assessment: cleaned })
        .eq('id', patientId);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patient(patientId) });
    },
  });
}

/** The therapists a receptionist or admin can assign work to. */
export function useTherapists() {
  return useQuery({
    queryKey: ['therapists'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, title, role')
        .eq('is_active', true)
        .in('role', ['therapist', 'admin'])
        .order('full_name');

      if (error) throw error;
      return data;
    },
    staleTime: 10 * 60 * 1000,
  });
}
