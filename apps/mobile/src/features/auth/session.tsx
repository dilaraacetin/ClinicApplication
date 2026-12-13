/**
 * Session and profile context. Roles read here only shape the UI; access
 * control is enforced by RLS in the database.
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { env } from '@/lib/env';
import { unregisterPush } from '@/features/notifications/push';
import { parkToken } from '@/lib/quick-login';
import { supabase } from '@/lib/supabase';

export type Role = 'admin' | 'therapist' | 'receptionist';

export type Profile = {
  id: string;
  user_id: string;
  clinic_id: string;
  full_name: string;
  role: Role;
  title: string | null;
};

type SessionState = {
  session: Session | null;
  profile: Profile | null;
  /** True until the initial session check completes. */
  isLoading: boolean;
  role: Role | null;
  isAdmin: boolean;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  // The profile is stored alongside the user it belongs to, so switching users
  // drops the previous profile without needing a separate setState.
  const [profileEntry, setProfileEntry] = useState<{
    userId: string;
    profile: Profile | null;
  } | null>(null);
  // When Supabase is not configured (e.g. missing .env) there is no session to wait for.
  const [isLoading, setIsLoading] = useState(env.isConfigured);

  useEffect(() => {
    if (!env.isConfigured) return;

    let active = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session);
      })
      // A corrupt token store or an unreachable server must not leave the session
      // hanging: drop it and let the user land on the login screen.
      .catch(() => {
        if (active) setSession(null);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      // Any event, INITIAL_SESSION included, means the initial check is done.
      setIsLoading(false);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id;

  useEffect(() => {
    if (!userId) return;

    let active = true;
    supabase
      .from('profiles')
      .select('id, user_id, clinic_id, full_name, role, title')
      .eq('user_id', userId)
      .single()
      .then(({ data }) => {
        if (active) setProfileEntry({ userId, profile: (data as Profile | null) ?? null });
      });

    return () => {
      active = false;
    };
  }, [userId]);

  // Null while there is no session, or the profile for this user has not loaded yet.
  const profile = userId && profileEntry?.userId === userId ? profileEntry.profile : null;

  const value = useMemo<SessionState>(
    () => ({
      session,
      profile,
      isLoading,
      role: profile?.role ?? null,
      isAdmin: profile?.role === 'admin',
      signOut: async () => {
        // Must run while the session is alive, or RLS refuses the delete.
        await unregisterPush();
        // With a quick-login PIN, park the refresh token and sign out `local`:
        // the default scope revokes all of the user's refresh tokens server-side.
        const parked = session?.refresh_token ? await parkToken(session.refresh_token) : false;
        await supabase.auth.signOut(parked ? { scope: 'local' } : undefined);
      },
    }),
    [session, profile, isLoading],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error('useSession may only be used inside a <SessionProvider>.');
  }
  return context;
}
