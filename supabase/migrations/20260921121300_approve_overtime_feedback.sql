-- `approve_overtime` raises when no row changed.
--
-- RLS filters rows rather than raising, so an UPDATE without a matching policy
-- touches zero rows and still succeeds. Raising lets the client tell "approved"
-- from "refused". Approver and timestamp are stamped by the overtime_records trigger.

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
