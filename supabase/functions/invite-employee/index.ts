/**
 * invite-employee — adds a colleague to the clinic.
 *
 * Creates the auth user and sends the invitation (both need the service role
 * key), then hands the rest to `admin_invite_employee`. Only the caller's own
 * profile id is passed, and the RPC reads the clinic from that row, so an admin
 * can neither name another actor nor invite into another clinic.
 *
 * Invoke:
 *   POST /functions/v1/invite-employee
 *   Authorization: Bearer <the admin's access token>
 *   { "full_name": "...", "email": "...", "role": "therapist",
 *     "title": "Fizyoterapist", "employment_type": "full_time",
 *     "schedule": [{ "weekday": 1, "starts_at": "09:00", "ends_at": "18:00" }] }
 */
import { HttpError, handle, json, requireAdmin } from '../_shared/admin.ts';

type ScheduleRow = { weekday: number; starts_at: string; ends_at: string };

type Payload = {
  /** Set on its own to send an outstanding invitation again. */
  profile_id?: string;
  full_name?: string;
  email?: string;
  role?: string;
  title?: string | null;
  employment_type?: string;
  schedule?: ScheduleRow[];
};

const ROLES = ['admin', 'therapist', 'receptionist'];

/**
 * Invitation landing route (`app/(auth)/set-password.tsx`). Must be listed in
 * `[auth] additional_redirect_urls`, or the auth server falls back to site_url
 * and the invitee lands on the login screen with no password.
 */
const INVITE_REDIRECT = Deno.env.get('INVITE_REDIRECT_URL') ?? 'klinikapp://set-password';
const EMPLOYMENT_TYPES = ['full_time', 'part_time'];

function parse(payload: Payload) {
  const fullName = payload.full_name?.trim() ?? '';
  const email = payload.email?.trim().toLowerCase() ?? '';
  const role = payload.role ?? '';

  if (fullName.length === 0) throw new HttpError(400, 'Ad soyad zorunlu.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new HttpError(400, 'Geçerli bir e-posta girin.');
  }
  if (!ROLES.includes(role)) throw new HttpError(400, 'Geçersiz rol.');

  const employmentType = payload.employment_type ?? 'full_time';
  if (!EMPLOYMENT_TYPES.includes(employmentType)) {
    throw new HttpError(400, 'Geçersiz çalışma tipi.');
  }

  // Validated here so no auth user is created for a request the database
  // would reject.
  const schedule = (payload.schedule ?? []).map((row) => {
    const weekday = Number(row.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      throw new HttpError(400, 'Geçersiz gün.');
    }
    if (!/^\d{2}:\d{2}$/.test(row.starts_at) || !/^\d{2}:\d{2}$/.test(row.ends_at)) {
      throw new HttpError(400, 'Geçersiz saat.');
    }
    if (row.ends_at <= row.starts_at) {
      throw new HttpError(400, 'Bitiş saati başlangıçtan sonra olmalı.');
    }
    return { weekday, starts_at: row.starts_at, ends_at: row.ends_at };
  });

  // One row per weekday. work_schedules enforces this with a unique constraint,
  // but only after the auth user exists; checking here gives a readable error
  // and leaves nothing half-built.
  const weekdays = schedule.map((row) => row.weekday);
  const duplicate = weekdays.find((day, index) => weekdays.indexOf(day) !== index);
  if (duplicate !== undefined) {
    const names = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
    throw new HttpError(400, `${names[duplicate]} için birden fazla çalışma saati verilmiş.`);
  }

  return { fullName, email, role, title: payload.title?.trim() || null, employmentType, schedule };
}

Deno.serve((request) =>
  handle(async () => {
    if (request.method !== 'POST') {
      return json({ error: 'POST bekleniyor.' }, 405);
    }

    const { admin, actorId, clinicId } = await requireAdmin(request);
    const payload = (await request.json().catch(() => ({}))) as Payload;

    // Resending needs nothing but the profile: the address lives in auth, and
    // the database decides whether that invitation is still open.
    if (payload.profile_id) {
      const { data: userId, error: rpcError } = await admin.rpc('admin_reinvite_employee', {
        p_actor: actorId,
        p_profile_id: payload.profile_id,
      });
      if (rpcError || !userId)
        throw new HttpError(403, rpcError?.message ?? 'Davet gönderilemedi.');

      const { data: user } = await admin.auth.admin.getUserById(userId);
      if (!user?.user?.email) throw new HttpError(500, 'Çalışanın e-postası bulunamadı.');

      const { error: resendError } = await admin.auth.admin.inviteUserByEmail(user.user.email, {
        redirectTo: INVITE_REDIRECT,
      });
      if (resendError) throw new HttpError(502, 'Davet e-postası gönderilemedi.');

      return json({ profile_id: payload.profile_id, resent: true });
    }

    const input = parse(payload);

    // Three cases: unknown address, an invitation nobody accepted, or someone
    // who already works here.
    const { data: matches, error: lookupError } = await admin.rpc('profile_by_email', {
      p_email: input.email,
    });
    if (lookupError) throw new HttpError(500, 'E-posta kontrol edilemedi.');

    const existing = matches?.[0] ?? null;

    if (existing) {
      // Another clinic's employee is not this admin's to re-invite, and neither
      // is a colleague who already signed in. The answer is the same for both
      // so it does not reveal which.
      if (existing.clinic_id !== clinicId || existing.activated_at !== null) {
        throw new HttpError(409, 'Bu e-posta zaten kayıtlı.');
      }

      const { error: rpcError } = await admin.rpc('admin_reinvite_employee', {
        p_actor: actorId,
        p_profile_id: existing.profile_id,
      });
      if (rpcError) throw new HttpError(403, rpcError.message);

      const { error: resendError } = await admin.auth.admin.inviteUserByEmail(input.email);
      if (resendError) throw new HttpError(502, 'Davet e-postası gönderilemedi.');

      return json({ profile_id: existing.profile_id, resent: true });
    }

    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(
      input.email,
      { data: { full_name: input.fullName }, redirectTo: INVITE_REDIRECT },
    );

    if (inviteError || !invited?.user) {
      // An address that exists in auth but has no profile here — a leftover, or
      // someone another clinic invited. Not ours to take over.
      throw new HttpError(409, 'Bu e-posta zaten kayıtlı.');
    }

    const { data: profileId, error: rpcError } = await admin.rpc('admin_invite_employee', {
      p_actor: actorId,
      p_user_id: invited.user.id,
      p_full_name: input.fullName,
      p_role: input.role,
      p_title: input.title,
      p_employment_type: input.employmentType,
      p_schedule: input.schedule,
    });

    if (rpcError) {
      // The e-mail is already sent, but an auth user without a profile is
      // useless, so it is removed.
      await admin.auth.admin.deleteUser(invited.user.id);
      throw new HttpError(403, rpcError.message);
    }

    return json({ profile_id: profileId, resent: false });
  }),
);
