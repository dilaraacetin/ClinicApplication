-- ===========================================================================
-- SEED 03 — Appointments, session notes and overtime
--
-- DEVELOPMENT ONLY.
--
-- Appointments are generated relative to `current_date`, so "today" looks full
-- whenever the seed is run. Today holds 18 appointments: 9 completed,
-- 1 cancelled, 8 planned.
-- ===========================================================================

-- The intended package usage counters. The `final` session notes inserted below
-- fire the package-decrement trigger and bump used_sessions. Because the seed
-- does not create a note for every past session, that bump is unwanted drift, so
-- the values are written back here after the notes are in. The trigger itself
-- stays intact and is exercised as normal.
create temp table seed_package_usage as
select id, used_sessions, status from public.patient_packages;

-- --- Today's appointments --------------------------------------------------
insert into public.appointments
  (id, clinic_id, patient_id, therapist_id, room_id,
   starts_at, ends_at, status, cancelled_reason)
select
  a.id,
  'c1111111-1111-1111-1111-111111111111',
  a.patient_id,
  a.therapist_id,
  a.room_id,
  (current_date + a.at_time) at time zone 'Europe/Istanbul',
  ((current_date + a.at_time) at time zone 'Europe/Istanbul')
    + make_interval(mins => a.minutes),
  a.status,
  a.cancelled_reason
from (values
  -- id, patient, therapist, room, time, duration, status, cancellation reason
  ('33330000-0000-0000-0000-000000000001'::uuid, '11110000-0000-0000-0000-000000000001'::uuid,
   'b0000000-0000-0000-0000-000000000002'::uuid, 'e0000000-0000-0000-0000-000000000011'::uuid,
   '09:00'::time, 60, 'completed', null::text),
  ('33330000-0000-0000-0000-000000000002'::uuid, '11110000-0000-0000-0000-000000000004'::uuid,
   'b0000000-0000-0000-0000-000000000004'::uuid, 'e0000000-0000-0000-0000-000000000023'::uuid,
   '09:00'::time, 60, 'completed', null),
  ('33330000-0000-0000-0000-000000000003'::uuid, '11110000-0000-0000-0000-000000000002'::uuid,
   'b0000000-0000-0000-0000-000000000002'::uuid, 'e0000000-0000-0000-0000-000000000011'::uuid,
   '10:00'::time, 60, 'completed', null),
  ('33330000-0000-0000-0000-000000000004'::uuid, '11110000-0000-0000-0000-000000000003'::uuid,
   'b0000000-0000-0000-0000-000000000003'::uuid, 'e0000000-0000-0000-0000-000000000012'::uuid,
   '10:00'::time, 60, 'completed', null),
  ('33330000-0000-0000-0000-000000000005'::uuid, '11110000-0000-0000-0000-000000000008'::uuid,
   'b0000000-0000-0000-0000-000000000004'::uuid, 'e0000000-0000-0000-0000-000000000023'::uuid,
   '10:00'::time, 60, 'completed', null),
  ('33330000-0000-0000-0000-000000000006'::uuid, '11110000-0000-0000-0000-000000000006'::uuid,
   'b0000000-0000-0000-0000-000000000002'::uuid, 'e0000000-0000-0000-0000-000000000011'::uuid,
   '11:00'::time, 60, 'completed', null),
  -- The cancellation rendered with a red dashed border in the calendar.
  ('33330000-0000-0000-0000-000000000007'::uuid, '11110000-0000-0000-0000-000000000005'::uuid,
   'b0000000-0000-0000-0000-000000000003'::uuid, 'e0000000-0000-0000-0000-000000000012'::uuid,
   '11:00'::time, 60, 'cancelled', 'Hasta rahatsızlandı, ertelendi'),
  ('33330000-0000-0000-0000-000000000008'::uuid, '11110000-0000-0000-0000-000000000019'::uuid,
   'b0000000-0000-0000-0000-000000000004'::uuid, 'e0000000-0000-0000-0000-000000000021'::uuid,
   '12:00'::time, 60, 'completed', null),
  -- Yasemin Koç's primary therapist is Ayşe Tan, but Zeynep takes this session,
  -- so the note carries the "yerine bakan terapist" label.
  ('33330000-0000-0000-0000-000000000009'::uuid, '11110000-0000-0000-0000-000000000018'::uuid,
   'b0000000-0000-0000-0000-000000000003'::uuid, 'e0000000-0000-0000-0000-000000000022'::uuid,
   '13:00'::time, 60, 'completed', null),
  ('33330000-0000-0000-0000-000000000010'::uuid, '11110000-0000-0000-0000-000000000007'::uuid,
   'b0000000-0000-0000-0000-000000000005'::uuid, 'e0000000-0000-0000-0000-000000000023'::uuid,
   '13:00'::time, 60, 'completed', null),
  ('33330000-0000-0000-0000-000000000011'::uuid, '11110000-0000-0000-0000-000000000010'::uuid,
   'b0000000-0000-0000-0000-000000000002'::uuid, 'e0000000-0000-0000-0000-000000000011'::uuid,
   '14:00'::time, 60, 'planned', null),
  ('33330000-0000-0000-0000-000000000012'::uuid, '11110000-0000-0000-0000-000000000012'::uuid,
   'b0000000-0000-0000-0000-000000000005'::uuid, 'e0000000-0000-0000-0000-000000000023'::uuid,
   '14:00'::time, 60, 'planned', null),
  ('33330000-0000-0000-0000-000000000013'::uuid, '11110000-0000-0000-0000-000000000014'::uuid,
   'b0000000-0000-0000-0000-000000000003'::uuid, 'e0000000-0000-0000-0000-000000000012'::uuid,
   '15:00'::time, 60, 'planned', null),
  ('33330000-0000-0000-0000-000000000014'::uuid, '11110000-0000-0000-0000-000000000015'::uuid,
   'b0000000-0000-0000-0000-000000000004'::uuid, 'e0000000-0000-0000-0000-000000000021'::uuid,
   '15:00'::time, 60, 'planned', null),
  ('33330000-0000-0000-0000-000000000015'::uuid, '11110000-0000-0000-0000-000000000013'::uuid,
   'b0000000-0000-0000-0000-000000000002'::uuid, 'e0000000-0000-0000-0000-000000000011'::uuid,
   '16:00'::time, 60, 'planned', null),
  ('33330000-0000-0000-0000-000000000016'::uuid, '11110000-0000-0000-0000-000000000009'::uuid,
   'b0000000-0000-0000-0000-000000000005'::uuid, 'e0000000-0000-0000-0000-000000000023'::uuid,
   '16:00'::time, 60, 'planned', null),
  ('33330000-0000-0000-0000-000000000017'::uuid, '11110000-0000-0000-0000-000000000016'::uuid,
   'b0000000-0000-0000-0000-000000000003'::uuid, 'e0000000-0000-0000-0000-000000000012'::uuid,
   '17:00'::time, 60, 'planned', null),
  ('33330000-0000-0000-0000-000000000018'::uuid, '11110000-0000-0000-0000-000000000017'::uuid,
   'b0000000-0000-0000-0000-000000000004'::uuid, 'e0000000-0000-0000-0000-000000000021'::uuid,
   '17:00'::time, 60, 'planned', null)
) as a(id, patient_id, therapist_id, room_id, at_time, minutes, status, cancelled_reason);

-- --- Late-finishing sessions on a past weekday ------------------------------
-- Inserting these two appointments as 'completed' fires the overtime trigger and
-- produces two records awaiting admin approval:
--   Emre Kaya    -> scheduled end 18:00, session ended 19:00  -> +1 h
--   Deniz Öztürk -> scheduled end 17:00, session ended 18:30  -> +1.5 h
do $$
declare
  past_weekday date := current_date - 1;
  tz text := 'Europe/Istanbul';
begin
  -- Work schedules are defined on weekdays, so step back to the nearest weekday.
  while extract(dow from past_weekday)::int not between 1 and 5 loop
    past_weekday := past_weekday - 1;
  end loop;

  insert into public.appointments
    (id, clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at, status)
  values
    ('33330000-0000-0000-0000-000000000101',
     'c1111111-1111-1111-1111-111111111111',
     '11110000-0000-0000-0000-000000000013',
     'b0000000-0000-0000-0000-000000000002',
     'e0000000-0000-0000-0000-000000000011',
     (past_weekday + '18:00'::time) at time zone tz,
     (past_weekday + '19:00'::time) at time zone tz,
     'completed'),
    ('33330000-0000-0000-0000-000000000102',
     'c1111111-1111-1111-1111-111111111111',
     '11110000-0000-0000-0000-000000000015',
     'b0000000-0000-0000-0000-000000000004',
     'e0000000-0000-0000-0000-000000000023',
     (past_weekday + '17:00'::time) at time zone tz,
     (past_weekday + '18:30'::time) at time zone tz,
     'completed');
end $$;

-- --- Session notes (SOAP) --------------------------------------------------
insert into public.session_notes
  (clinic_id, appointment_id, patient_id, author_id,
   subjective, objective, assessment, plan, status)
values
  ('c1111111-1111-1111-1111-111111111111',
   '33330000-0000-0000-0000-000000000001', '11110000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000002',
   'Bel ağrısı 6/10''dan 4/10''a indi. Sabah tutukluğu sürüyor, uzun oturunca artıyor.',
   'Lomber fleksiyon 55°, ekstansiyon ağrılı. Core stabilizasyon 2. seviye, köprü 3x12. Reformer yay: kırmızı + mavi.',
   'Ağrı düzeyinde belirgin azalma. Sol bacağa yayılım azaldı, nörolojik bulgu yok.',
   'Yüzüstü ekstansiyon serisine geçilecek. Ev programı: günde 2 kez kedi-deve ve glut köprüsü.',
   'final'),
  ('c1111111-1111-1111-1111-111111111111',
   '33330000-0000-0000-0000-000000000002', '11110000-0000-0000-0000-000000000004',
   'b0000000-0000-0000-0000-000000000004',
   'Diz ön yüzünde merdiven inerken zorlanma. Ağrı 3/10.',
   'Diz ROM 0-130°. Kuadriseps kas testi 4/5. Tek ayak denge 18 sn.',
   'Post-op 10. hafta hedeflerine uygun ilerleme. Kuadriseps kuvvetinde artış var.',
   'Eksantrik çökme çalışması eklenecek. Koşuya geçiş için 4 hafta daha.',
   'final'),
  ('c1111111-1111-1111-1111-111111111111',
   '33330000-0000-0000-0000-000000000004', '11110000-0000-0000-0000-000000000003',
   'b0000000-0000-0000-0000-000000000003',
   'Omuzda gece ağrısı azaldı, uyku bölünmüyor. Baş üstü hareket hâlâ zor.',
   'Omuz abdüksiyon aktif 140°, pasif 165°. Rotator cuff izometrik testleri ağrısız.',
   'Tendinitte gerileme. Skapular ritimde hafif bozukluk sürüyor.',
   'Skapular stabilizasyon ağırlıklı program. Baş üstü yüklenme henüz yok.',
   'final'),
  ('c1111111-1111-1111-1111-111111111111',
   '33330000-0000-0000-0000-000000000006', '11110000-0000-0000-0000-000000000006',
   'b0000000-0000-0000-0000-000000000002',
   'Uzun araç kullanımı sonrası ağrı 7/10''a çıkmış. Bu hafta 2 gün işe gidememiş.',
   'Lomber paravertebral spazm palpe edildi. SLR sağ 60° pozitif. Yürüyüş antaljik.',
   'Akut alevlenme dönemi. Yüklenme azaltılmalı.',
   'Bu hafta yalnızca mobilizasyon ve solunum çalışması. Hekim kontrolü önerildi.',
   'final'),
  -- The author is not the patient's primary therapist, so the trigger sets is_substitute.
  ('c1111111-1111-1111-1111-111111111111',
   '33330000-0000-0000-0000-000000000009', '11110000-0000-0000-0000-000000000018',
   'b0000000-0000-0000-0000-000000000003',
   'Yaygın kas ağrısı ve yorgunluk. Bu hafta uyku kalitesi daha iyi.',
   'Düşük tempolu reformer akışı, hafif yay direnci. Seans sonu ağrı artışı olmadı.',
   'Düşük yoğunluklu egzersize iyi yanıt. Aşırı yüklenmeden kaçınmak gerekiyor.',
   'Aynı yoğunlukta devam. Ayşe Tan ile sonraki seansta program gözden geçirilecek.',
   'final'),
  -- Draft: filled in by the therapist before the session, not yet finalised.
  ('c1111111-1111-1111-1111-111111111111',
   '33330000-0000-0000-0000-000000000011', '11110000-0000-0000-0000-000000000010',
   'b0000000-0000-0000-0000-000000000002',
   'Omuz sıkışma şikâyeti — seans öncesi ön değerlendirme notu.',
   null, null, null,
   'draft');

-- --- Write the package counters back to their intended values ---------------
-- (See the explanation at the top of this file.)
update public.patient_packages pp
set used_sessions = s.used_sessions,
    status = s.status
from seed_package_usage s
where s.id = pp.id
  and (pp.used_sessions is distinct from s.used_sessions
       or pp.status is distinct from s.status);

drop table seed_package_usage;
