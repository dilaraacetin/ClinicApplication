/**
 * SOAP session notes.
 *
 * Saving a note as `final` is what deducts the session from the package and
 * completes the appointment — the database triggers do that, the client only
 * flips the status (docs/00-PROJE-GENEL.md § 6).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

export type SessionNote = {
  id: string;
  appointmentId: string;
  patientId: string;
  authorId: string;
  authorName: string;
  /** False once the author has left; their signature says so (docs/04 § 3.4). */
  authorIsActive: boolean;
  subjective: string | null;
  objective: string | null;
  assessment: string | null;
  plan: string | null;
  /** Written by someone other than the patient's primary therapist. */
  isSubstitute: boolean;
  status: 'draft' | 'final';
  finalizedAt: string | null;
  createdAt: string;
  appointmentStartsAt: string | null;
  roomLabel: string | null;
  amendments: {
    id: string;
    content: string;
    createdAt: string;
    authorName: string;
    authorIsActive: boolean;
  }[];
};

type NoteRow = {
  id: string;
  appointment_id: string;
  patient_id: string;
  author_id: string;
  subjective: string | null;
  objective: string | null;
  assessment: string | null;
  plan: string | null;
  is_substitute: boolean;
  status: string;
  finalized_at: string | null;
  created_at: string;
  author: { full_name: string; is_active: boolean } | null;
  appointment: {
    starts_at: string;
    room: { sort_order: number; floor: { sort_order: number } | null } | null;
  } | null;
  amendments: {
    id: string;
    content: string;
    created_at: string;
    author: { full_name: string; is_active: boolean } | null;
  }[];
};

const NOTE_SELECT = `
  id, appointment_id, patient_id, author_id, subjective, objective, assessment, plan,
  is_substitute, status, finalized_at, created_at,
  author:profiles ( full_name, is_active ),
  appointment:appointments ( starts_at, room:rooms ( sort_order, floor:floors ( sort_order ) ) ),
  amendments:note_amendments ( id, content, created_at, author:profiles ( full_name, is_active ) )
`;

function toNote(row: NoteRow): SessionNote {
  const floorNo = row.appointment?.room?.floor?.sort_order;
  const roomNo = row.appointment?.room?.sort_order;

  return {
    id: row.id,
    appointmentId: row.appointment_id,
    patientId: row.patient_id,
    authorId: row.author_id,
    authorName: row.author?.full_name ?? '—',
    authorIsActive: row.author?.is_active ?? true,
    subjective: row.subjective,
    objective: row.objective,
    assessment: row.assessment,
    plan: row.plan,
    isSubstitute: row.is_substitute,
    status: row.status as SessionNote['status'],
    finalizedAt: row.finalized_at,
    createdAt: row.created_at,
    appointmentStartsAt: row.appointment?.starts_at ?? null,
    roomLabel: floorNo != null && roomNo != null ? `K${floorNo}·S${roomNo}` : null,
    amendments: row.amendments
      .map((amendment) => ({
        id: amendment.id,
        content: amendment.content,
        createdAt: amendment.created_at,
        authorName: amendment.author?.full_name ?? '—',
        authorIsActive: amendment.author?.is_active ?? true,
      }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  };
}

export function usePatientNotes(patientId: string) {
  return useQuery({
    queryKey: queryKeys.notes(patientId),
    queryFn: async (): Promise<SessionNote[]> => {
      const { data, error } = await supabase
        .from('session_notes')
        .select(NOTE_SELECT)
        .eq('patient_id', patientId)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return (data as unknown as NoteRow[]).map(toNote);
    },
    enabled: Boolean(patientId),
  });
}

/** The existing note for an appointment, if the therapist already started a draft. */
export function useAppointmentNote(appointmentId: string) {
  return useQuery({
    queryKey: ['note', 'appointment', appointmentId],
    queryFn: async (): Promise<SessionNote | null> => {
      const { data, error } = await supabase
        .from('session_notes')
        .select(NOTE_SELECT)
        .eq('appointment_id', appointmentId)
        .maybeSingle();

      if (error) throw error;
      return data ? toNote(data as unknown as NoteRow) : null;
    },
    enabled: Boolean(appointmentId),
  });
}

export type NoteDraft = {
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
};

export function useSaveNote(appointmentId: string, patientId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      clinicId: string;
      authorId: string;
      draft: NoteDraft;
      status: 'draft' | 'final';
      /** Set when a draft already exists and is being updated. */
      existingNoteId?: string;
    }) => {
      const payload = {
        subjective: input.draft.subjective.trim() || null,
        objective: input.draft.objective.trim() || null,
        assessment: input.draft.assessment.trim() || null,
        plan: input.draft.plan.trim() || null,
        status: input.status,
      };

      if (input.existingNoteId) {
        const { error } = await supabase
          .from('session_notes')
          .update(payload)
          .eq('id', input.existingNoteId);
        if (error) throw error;
        return;
      }

      const { error } = await supabase.from('session_notes').insert({
        ...payload,
        clinic_id: input.clinicId,
        appointment_id: appointmentId,
        patient_id: patientId,
        author_id: input.authorId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      // Finalising changes the package counter and the appointment status too.
      void queryClient.invalidateQueries({ queryKey: queryKeys.notes(patientId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.patient(patientId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.packages(patientId) });
      void queryClient.invalidateQueries({ queryKey: ['note', 'appointment', appointmentId] });
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
      void queryClient.invalidateQueries({ queryKey: ['day-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['patients'] });
    },
  });
}

/** A final note is never edited; corrections are appended as amendments. */
export function useAddAmendment(patientId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      clinicId: string;
      sessionNoteId: string;
      authorId: string;
      content: string;
    }) => {
      const { error } = await supabase.from('note_amendments').insert({
        clinic_id: input.clinicId,
        session_note_id: input.sessionNoteId,
        author_id: input.authorId,
        content: input.content.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notes(patientId) });
    },
  });
}
