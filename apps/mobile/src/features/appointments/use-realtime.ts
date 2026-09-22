/**
 * Live calendar and dashboard (docs/01-BACKEND.md § 5).
 *
 * Two people book into the same clinic at once, so a calendar that only
 * refreshes on navigation shows a slot that someone else has already taken.
 * This subscribes to appointment changes and lets TanStack Query refetch.
 *
 * The realtime stream is subject to RLS, so a therapist is only told about
 * their own appointments — the same rows they could have queried anyway.
 */
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/features/auth/session';
import { supabase } from '@/lib/supabase';
import { env } from '@/lib/env';

/**
 * Subscribes for as long as the calling screen is mounted. Several screens may
 * call it at once; each gets its own channel, which Supabase multiplexes over
 * one socket.
 */
export function useAppointmentsRealtime(enabled = true) {
  const queryClient = useQueryClient();
  const { session } = useSession();

  useEffect(() => {
    if (!enabled || !env.isConfigured || !session) return;

    const channel = supabase
      .channel(`appointments-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => {
        // Which day changed is not worth deriving from the payload: an
        // appointment can be moved between days, so both the old and the new
        // day need refreshing. Invalidating the prefix covers every cached
        // day, and only the days actually on screen refetch.
        void queryClient.invalidateQueries({ queryKey: ['appointments'] });
        void queryClient.invalidateQueries({ queryKey: ['day-summary'] });
        void queryClient.invalidateQueries({ queryKey: ['team-overview'] });
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [enabled, queryClient, session]);
}

/** Session notes change the package counters and the appointment status. */
export function useSessionNotesRealtime(enabled = true) {
  const queryClient = useQueryClient();
  const { session } = useSession();

  useEffect(() => {
    if (!enabled || !env.isConfigured || !session) return;

    const channel = supabase
      .channel(`session-notes-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'session_notes' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['appointments'] });
        void queryClient.invalidateQueries({ queryKey: ['day-summary'] });
        void queryClient.invalidateQueries({ queryKey: ['patients'] });
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [enabled, queryClient, session]);
}
