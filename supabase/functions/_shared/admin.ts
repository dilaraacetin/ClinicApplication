/**
 * Shared code for the employee-management functions. Creating or banning an
 * auth user needs the service role key, so it happens here. Authorization is
 * not decided here: the caller's profile id goes to the database functions,
 * which own the rules.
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
 * Verifies the caller's JWT with the auth server and reads the role from
 * `profiles`, not from token claims: a claim reflects issue time, so a
 * recently retired admin would still carry one.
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
