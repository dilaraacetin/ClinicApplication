/**
 * Session and profile context. Roles are read from here, but access control is
 * not merely a matter of hiding UI — it is enforced by RLS in the database
 * (docs/00-PROJE-GENEL.md § 3).
 *
 * Phase 0 only sets up the session/role plumbing; the login screen and
 * role-based routing arrive in phase 2.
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
        // Before the session goes: with it gone, RLS would refuse the delete
        // and the next person on this device would get the previous account's
        // pushes (docs/05 § 4, criterion 6).
        await unregisterPush();
        // If this device has a quick-login PIN, the current refresh token is
        // parked behind it before the session is torn down. The sign-out then
        // has to be `local`: the default revokes every refresh token for the
        // user server-side, which would leave the PIN unlocking nothing.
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
