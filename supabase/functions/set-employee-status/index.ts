/**
 * set-employee-status — retires a colleague, or brings one back (docs/04 § 2).
 *
 * Two things have to happen together and only one of them is a database write:
 * the profile is marked inactive, and the auth user is banned so the account
 * cannot sign in. A direct UPDATE from the app would do the first and silently
 * skip the second, which is why `profiles_guard_active_column` refuses it and
 * this is the only way through.
 *
 * The account is never deleted. Session notes, overtime and the audit trail
 * stay exactly as they are.
 *
 * Future appointments are deliberately NOT cancelled; the count comes back so
 * the manager can move them to another therapist on purpose.
 *
 * Invoke:
 *   POST /functions/v1/set-employee-status
 *   Authorization: Bearer <the admin's access token>
 *   { "profile_id": "…", "active": false }
 */
import { HttpError, handle, json, requireAdmin } from '../_shared/admin.ts';

// Long enough to be permanent in practice, and reversible — a ban is lifted by
// setting it to 'none', which is what reactivation does.
const BAN_DURATION = '876000h';

Deno.serve((request) =>
  handle(async () => {
    if (request.method !== 'POST') {
      return json({ error: 'POST bekleniyor.' }, 405);
    }

    const { admin, actorId } = await requireAdmin(request);
    const payload = (await request.json().catch(() => ({}))) as {
      profile_id?: string;
      active?: boolean;
    };

    if (!payload.profile_id || typeof payload.active !== 'boolean') {
      throw new HttpError(400, 'Eksik parametre.');
    }

    // Every rule — not yourself, not the last admin, same clinic — is checked
    // in here, and the audit entry is written in the same transaction as the
    // change.
    const { data, error } = await admin.rpc('admin_set_employee_status', {
      p_actor: actorId,
      p_profile_id: payload.profile_id,
      p_active: payload.active,
    });

    if (error) throw new HttpError(403, error.message);

    const result = data?.[0];
    if (!result) throw new HttpError(500, 'Durum güncellenemedi.');

    const { error: banError } = await admin.auth.admin.updateUserById(result.user_id, {
      ban_duration: payload.active ? 'none' : BAN_DURATION,
    });

    if (banError) {
      // The profile says inactive but the account could still sign in — the one
      // outcome worse than failing outright. Put the profile back and report it.
      await admin.rpc('admin_set_employee_status', {
        p_actor: actorId,
        p_profile_id: payload.profile_id,
        p_active: !payload.active,
      });
      throw new HttpError(502, 'Hesap durumu güncellenemedi; değişiklik geri alındı.');
    }

    return json({ future_appointments: result.future_appointments });
  }),
);
