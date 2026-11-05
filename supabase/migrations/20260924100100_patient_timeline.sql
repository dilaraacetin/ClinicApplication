-- Patient timeline and export audit (docs/03-TIMELINE-PDF.md § 2).
--
-- One call returns the patient's whole clinical history in date order, so the
-- screen does not stitch six queries together and get the ordering subtly
-- wrong. Events are heterogeneous, so each carries a `payload` shaped for its
-- own type rather than a wide table of mostly-null columns.

-- A PDF leaving the device is its own kind of access and deserves its own verb.
alter table public.audit_logs drop constraint audit_logs_action_check;
alter table public.audit_logs
  add constraint audit_logs_action_check
  check (action in ('read', 'insert', 'update', 'delete', 'export'));

create or replace function public.get_patient_timeline(p_patient_id uuid)
returns table (
  event_type text,
  occurred_at timestamptz,
  entity_id uuid,
  payload jsonb
)
language sql
stable
set search_path = public, extensions
as $$
  -- Every branch filters on the patient the caller can actually open; RLS on
  -- the underlying tables does the enforcing, this just keeps it explicit.
  with accessible as (
    select p.id, p.clinic_id, p.created_at, p.initial_assessment, p.updated_at
    from public.patients p
    where p.id = p_patient_id
  ),
  -- Session numbers are positional: the nth finalised note for this patient.
  numbered_notes as (
    select
      sn.id,
      sn.appointment_id,
      sn.subjective,
      sn.plan,
      sn.is_substitute,
      sn.finalized_at,
      sn.created_at,
      row_number() over (
        order by coalesce(sn.finalized_at, sn.created_at)
      )::int as session_number
    from public.session_notes sn
    where sn.patient_id = p_patient_id
      and sn.status = 'final'
  )
  select 'registered', a.created_at, a.id, jsonb_build_object()
  from accessible a

  union all
  select
    'assessment',
    a.updated_at,
    a.id,
    jsonb_build_object('field_count', (select count(*) from jsonb_object_keys(a.initial_assessment)))
  from accessible a
  where a.initial_assessment is not null
    and a.initial_assessment <> '{}'::jsonb

  union all
  select
    'package_purchased',
    pp.purchased_at,
    pp.id,
    jsonb_build_object(
      'name', coalesce(pd.name, 'Paket'),
      'total_sessions', pp.total_sessions,
      'price', pp.price
    )
  from public.patient_packages pp
  left join public.package_definitions pd on pd.id = pp.package_definition_id
  where pp.patient_id = p_patient_id

  union all
  select
    'session_completed',
    coalesce(n.finalized_at, n.created_at),
    n.id,
    jsonb_build_object(
      'session_number', n.session_number,
      'therapist_name', pr.full_name,
      'room_label', rl.label,
      -- The card shows an opening line, not the note; the full text is one tap
      -- away and goes through the same audited screen.
      'subjective', left(coalesce(n.subjective, ''), 80),
      'plan', left(coalesce(n.plan, ''), 80),
      'is_substitute', n.is_substitute,
      'appointment_id', n.appointment_id
    )
  from numbered_notes n
  join public.appointments a2 on a2.id = n.appointment_id
  join public.profiles pr on pr.id = a2.therapist_id
  left join public.room_labels rl on rl.room_id = a2.room_id

  union all
  -- Same-day measurements are one event; three readings taken at the desk
  -- should not push the rest of the history off the screen.
  select
    'measurement',
    min(m.measured_at),
    null::uuid,
    jsonb_build_object(
      'items',
      jsonb_agg(
        jsonb_build_object('kind', m.kind, 'value', m.value, 'unit', m.unit)
        order by m.kind
      )
    )
  from public.patient_measurements m
  where m.patient_id = p_patient_id
  group by (m.measured_at at time zone 'Europe/Istanbul')::date

  union all
  select
    case when a3.status = 'no_show' then 'no_show' else 'cancelled' end,
    a3.starts_at,
    a3.id,
    jsonb_build_object(
      'therapist_name', pr2.full_name,
      'room_label', rl2.label,
      'reason', a3.cancelled_reason
    )
  from public.appointments a3
  join public.profiles pr2 on pr2.id = a3.therapist_id
  left join public.room_labels rl2 on rl2.room_id = a3.room_id
  where a3.patient_id = p_patient_id
    and a3.status in ('cancelled', 'no_show')

  order by 2 desc;
$$;

grant execute on function public.get_patient_timeline(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Audit entries for viewing the timeline and for exporting a report
-- ---------------------------------------------------------------------------

create or replace function public.log_patient_timeline_view(p_patient_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid;
  actor_clinic uuid;
begin
  actor := public.current_profile_id();
  actor_clinic := public.current_clinic_id();

  if actor is null or actor_clinic is null then
    raise exception 'Oturum bulunamadı.';
  end if;

  if not public.can_access_patient(p_patient_id) then
    raise exception 'Hasta bulunamadı.';
  end if;

  insert into public.audit_logs (clinic_id, actor_id, action, entity, entity_id, meta)
  values (actor_clinic, actor, 'read', 'patients', p_patient_id,
          jsonb_build_object('source', 'timeline_view'));
end;
$$;

grant execute on function public.log_patient_timeline_view(uuid) to authenticated;

/**
 * Called BEFORE a PDF is produced. If this fails, nothing is generated — an
 * unlogged export of a patient's whole history is exactly what the audit trail
 * exists to prevent.
 */
create or replace function public.log_patient_export(
  p_patient_id uuid,
  p_include_financials boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid;
  actor_clinic uuid;
  actor_role text;
begin
  actor := public.current_profile_id();
  actor_clinic := public.current_clinic_id();
  actor_role := public.current_profile_role();

  if actor is null or actor_clinic is null then
    raise exception 'Oturum bulunamadı.';
  end if;

  -- Reception does not export patient histories (docs/03 § 4).
  if actor_role not in ('admin', 'therapist') then
    raise exception 'Bu rol hasta raporu dışa aktaramaz.';
  end if;

  if not public.can_access_patient(p_patient_id) then
    raise exception 'Hasta bulunamadı.';
  end if;

  insert into public.audit_logs (clinic_id, actor_id, action, entity, entity_id, meta)
  values (actor_clinic, actor, 'export', 'patients', p_patient_id,
          jsonb_build_object(
            'source', 'pdf_report',
            'include_financials', p_include_financials
          ));
end;
$$;

grant execute on function public.log_patient_export(uuid, boolean) to authenticated;
