-- A fourth measurement kind: lumbar flexion in degrees.
--
-- The report in the design carries a "LOMBER FLEKSİYON" column alongside
-- weight, height and pain. § 2 of the spec calls the kind list extensible, and
-- this is what extending it looks like: widen both checks, teach the unit
-- trigger the new pairing.

alter table public.patient_measurements drop constraint patient_measurements_kind_check;
alter table public.patient_measurements
  add constraint patient_measurements_kind_check
  check (kind in ('weight', 'height', 'pain_score', 'lumbar_flexion'));

alter table public.patient_measurements drop constraint patient_measurements_unit_check;
alter table public.patient_measurements
  add constraint patient_measurements_unit_check
  check (unit in ('kg', 'cm', '0-10', 'derece'));

create or replace function public.patient_measurements_check_unit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.kind = 'weight' and new.unit <> 'kg')
     or (new.kind = 'height' and new.unit <> 'cm')
     or (new.kind = 'pain_score' and new.unit <> '0-10')
     or (new.kind = 'lumbar_flexion' and new.unit <> 'derece') then
    raise exception 'Ölçüm birimi türüyle uyuşmuyor: % / %', new.kind, new.unit;
  end if;

  if new.kind = 'pain_score' and (new.value < 0 or new.value > 10) then
    raise exception 'Ağrı skoru 0 ile 10 arasında olmalı.';
  end if;

  -- A spine does not bend past a right angle plus a bit; a typo like 550 is
  -- worth catching at the door.
  if new.kind = 'lumbar_flexion' and (new.value < 0 or new.value > 120) then
    raise exception 'Lomber fleksiyon 0 ile 120 derece arasında olmalı.';
  end if;

  if new.kind in ('weight', 'height') and new.value <= 0 then
    raise exception 'Ölçüm değeri sıfırdan büyük olmalı.';
  end if;

  return new;
end;
$$;
