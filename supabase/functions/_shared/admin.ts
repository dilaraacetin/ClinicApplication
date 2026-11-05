/**
 * Shared plumbing for the employee-management functions.
 *
 * The service role key never reaches the app, so anything that creates or bans
 * an auth user has to happen here. What this file does NOT do is decide who is
 * allowed to: it identifies the caller and hands their profile id to the
 * database functions, which own the rules (supabase/migrations — docs/04 § 2).
 */
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

export type AdminContext = {
  /** Full-rights client: creating auth users, sending invitations, banning. */
  admin: SupabaseClient;
  /** The signed-in admin's profile id — the actor every rule is checked against. */
  actorId: string;
  clinicId: string;
};

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new HttpError(500, 'Sunucu yapılandırması eksik.');
  return value;
}

/**
 * Establishes who is calling.
 *
 * The caller's JWT is verified by asking the auth server about it rather than
 * by trusting its contents, and the role is read from `profiles` rather than
 * from the token — a claim in a token is whatever was true when it was issued,
 * and an admin who was retired an hour ago would still be carrying one.
 */
export async function requireAdmin(request: Request): Promise<AdminContext> {
  const authorization = request.headers.get('Authorization') ?? '';
  const token = authorization.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'Oturum bulunamadı.');

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) throw new HttpError(401, 'Oturum geçersiz.');

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('id, clinic_id, role, is_active')
    .eq('user_id', userData.user.id)
    .maybeSingle();

  if (profileError) throw new HttpError(500, 'Profil okunamadı.');
  if (!profile || !profile.is_active || profile.role !== 'admin') {
    throw new HttpError(403, 'Bu işlem için yönetici yetkisi gerekir.');
  }

  return { admin, actorId: profile.id, clinicId: profile.clinic_id };
}

/** Turns a thrown HttpError into its response and anything else into a 500. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message }, error.status);
    }
    console.error(error);
    return json({ error: 'Beklenmeyen bir hata oluştu.' }, 500);
  }
}
