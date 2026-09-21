import { type ReactNode } from 'react';
import { useSession } from '@/features/auth/session';

type AdminOnlyProps = {
  children: ReactNode;
  /** Rendered when the user is not an admin; nothing is rendered when omitted. */
  fallback?: ReactNode;
};

/**
 * Hides admin-only content from non-admin roles. This is a UI gate only —
 * the real enforcement lives in the database RLS policies.
 */
export function AdminOnly({ children, fallback = null }: AdminOnlyProps) {
  const { isAdmin } = useSession();
  return <>{isAdmin ? children : fallback}</>;
}
