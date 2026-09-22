-- Make `approve_overtime` fail loudly instead of quietly doing nothing.
--
-- RLS filters rows rather than raising, so an UPDATE by a role without a
-- matching policy touches zero rows and still returns success. The original
-- function inherited that behaviour: a therapist tapping "Onayla" would get a
-- silent no-op that the client reported as done.
--
-- The function now reports how many records it changed and raises when that is
-- none, so the client can tell "approved" from "refused". The approver identity
-- and timestamp are still stamped by the trigger on overtime_records.

create or replace function public.approve_overtime(p_overtime_id uuid, p_approved boolean)
returns void
language plpgsql
set search_path = public, extensions
as $$
declare
  affected int;
begin
  update public.overtime_records
  set status = case when p_approved then 'approved' else 'rejected' end
  where id = p_overtime_id
    and status = 'pending';

  get diagnostics affected = row_count;

  if affected = 0 then
    raise exception 'Ekstra mesai kaydı güncellenemedi: kayıt bulunamadı, zaten sonuçlanmış ya da yetkiniz yok.'
      using errcode = 'check_violation';
  end if;
end;
$$;

grant execute on function public.approve_overtime(uuid, boolean) to authenticated;
