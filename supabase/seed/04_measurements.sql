-- ===========================================================================
-- SEED 04 — Patient measurements
--
-- DEVELOPMENT ONLY. Fictional figures.
--
-- Ayşe Yılmaz gets a run of weekly weights so the timeline's chart has
-- something to draw (it needs three readings before it appears), plus a pain
-- score trending down alongside her sessions. A few other patients get single
-- readings so the timeline is not uniformly rich.
-- ===========================================================================

insert into public.patient_measurements
  (clinic_id, patient_id, recorded_by, measured_at, kind, value, unit)
select
  'c1111111-1111-1111-1111-111111111111',
  m.patient_id,
  m.recorded_by,
  now() - (m.days_ago || ' days')::interval,
  m.kind,
  m.value,
  m.unit
from (values
  -- Ayşe Yılmaz — weekly weights, slowly coming down
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 35, 'weight', 75.4, 'kg'),
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 28, 'weight', 74.8, 'kg'),
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 21, 'weight', 74.1, 'kg'),
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 14, 'weight', 73.6, 'kg'),
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 7, 'weight', 72.9, 'kg'),
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 35, 'height', 164, 'cm'),
  -- Pain score falling as treatment progresses
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 35, 'pain_score', 7, '0-10'),
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 21, 'pain_score', 6, '0-10'),
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 7, 'pain_score', 4, '0-10'),
  -- Lumbar flexion improving alongside the pain score
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 35, 'lumbar_flexion', 35, 'derece'),
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 21, 'lumbar_flexion', 48, 'derece'),
  ('11110000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 7, 'lumbar_flexion', 55, 'derece'),
  -- Others: a single reading each
  ('11110000-0000-0000-0000-000000000004'::uuid, 'b0000000-0000-0000-0000-000000000004'::uuid, 20, 'weight', 81.2, 'kg'),
  ('11110000-0000-0000-0000-000000000004'::uuid, 'b0000000-0000-0000-0000-000000000004'::uuid, 20, 'pain_score', 3, '0-10'),
  ('11110000-0000-0000-0000-000000000006'::uuid, 'b0000000-0000-0000-0000-000000000002'::uuid, 12, 'pain_score', 7, '0-10'),
  ('11110000-0000-0000-0000-000000000003'::uuid, 'b0000000-0000-0000-0000-000000000003'::uuid, 15, 'weight', 63.0, 'kg')
) as m(patient_id, recorded_by, days_ago, kind, value, unit);
