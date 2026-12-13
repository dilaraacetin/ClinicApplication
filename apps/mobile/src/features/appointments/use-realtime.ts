/**
 * Live calendar and dashboard: subscribes to appointment changes and lets
 * TanStack Query refetch. The realtime stream is subject to RLS, so a therapist
 * only hears about rows they could query anyway.
 */
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/features/auth/session';
import { supabase } from '@/lib/supabase';
import { env } from '@/lib/env';

/**
 * Subscribes while the calling screen is mounted. Each caller gets its own
 * channel; Supabase multiplexes them over one socket.
 */
export function useAppointmentsRealtime(enabled = true) {
  const queryClient = useQueryClient();
  const { session } = useSession();

  useEffect(() => {
    if (!enabled || !env.isConfigured || !session) return;

    const channel = supabase
      .channel(`appointments-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => {
        // A move can touch two days, so invalidate the whole prefix; only the
        // days on screen refetch.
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
