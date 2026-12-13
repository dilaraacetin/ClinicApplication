import { type ReactNode } from 'react';
import { useSession } from '@/features/auth/session';

type AdminOnlyProps = {
  children: ReactNode;
  /** Rendered when the user is not an admin; nothing is rendered when omitted. */
  fallback?: ReactNode;
};

/** Hides admin-only content from other roles. UI only; RLS does the enforcing. */
export function AdminOnly({ children, fallback = null }: AdminOnlyProps) {
  const { isAdmin } = useSession();
  return <>{isAdmin ? children : fallback}</>;
}
