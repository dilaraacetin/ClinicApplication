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
 * `2026-0184` — the registration year plus the clinic-issued number. The
 * database has the same function, but the number is printed beside data the
 * client already holds, so it is composed here rather than asked for again.
 */
function displayPatientNo(row: Pick<PatientRow, 'created_at' | 'patient_number'>): string {
  return `${new Date(row.created_at).getFullYear()}-${String(row.patient_number).padStart(4, '0')}`;
}

/**
 * Balances live in a view, which PostgREST cannot embed through a foreign key,
 * so they are fetched alongside and merged by patient id.
 *
 * Chunked, because the id list travels in the URL: a single request carrying
 * every patient of a clinic with more than about 207 of them came back
 * `414 URI Too Long`, and this screen showed its error state rather than a
 * shorter list. See selectByIds.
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

/**
 * PostgREST will not return more rows than this in one response, whatever the
 * query asks for — `max_rows = 1000` in supabase/config.toml. Keep the two in
 * step; the screen uses this to tell the user when it is showing a prefix of
 * the clinic rather than the whole of it.
 */
const POSTGREST_MAX_ROWS = 1000;

export type PatientList = {
  patients: PatientListItem[];
  /**
   * The clinic has more patients than one response can carry, so the filter
   * chips, their counts and the sort all describe the first
   * POSTGREST_MAX_ROWS patients by name and not the clinic.
   *
   * This matters more than it looks. "Borçlu" is the list somebody works
   * through to chase unpaid balances, so a quietly short one is worse than an
   * error: it looks finished. Searching still reaches every patient, because
   * the search runs in the database.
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

      // Server-side search across name, phone and diagnosis (docs/02-MOBILE.md § 3.6).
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
        // Exactly max_rows back means the server stopped early. A clinic with
        // exactly that many patients reads as truncated too, and the sentence
        // it produces — "the first 1000 are shown" — is still true.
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
 * Records that this user opened the patient's record (KVKK read audit —
 * docs/00-PROJE-GENEL.md § 7.2). Failure must never block the screen, so the
 * error is swallowed; the write itself is enforced server-side.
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
 * Records "please do not text me".
 *
 * Not a clinical field, so the column-restriction trigger leaves it open to
 * every role that can edit a patient — deliberately: the person who hears the
 * request is as likely to be the therapist mid-session as the receptionist.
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

/** The therapists a receptionist or admin can assign work to. */
/**
 * The Assessment tab is view/edit (docs/02-MOBILE.md § 3.7). Only the clinical
 * columns are touched here, which is also all a therapist is allowed to change
 * (see the patients_restrict_therapist_columns trigger).
 */
export function useUpdateAssessment(patientId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (assessment: Record<string, string>) => {
      // Blank fields are dropped rather than stored as empty strings, so an
      // untouched form does not litter the record with keys.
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
