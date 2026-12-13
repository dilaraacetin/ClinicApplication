/**
 * set-employee-status — retires a colleague, or brings one back.
 *
 * Marks the profile inactive and bans the auth user together; a direct UPDATE
 * would skip the ban, so `profiles_guard_active_column` refuses it. Nothing is
 * deleted, and future appointments are not cancelled: their count is returned
 * so the manager can reassign them.
 *
 * Invoke:
 *   POST /functions/v1/set-employee-status
 *   Authorization: Bearer <the admin's access token>
 *   { "profile_id": "…", "active": false }
 */
import { HttpError, handle, json, requireAdmin } from '../_shared/admin.ts';

// Effectively permanent; reactivation lifts it with 'none'.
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

    // Checks the rules (not yourself, not the last admin, same clinic) and
    // writes the audit entry in the same transaction.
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
      // An inactive profile whose account can still sign in is worse than
      // failing, so the profile change is reverted.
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
