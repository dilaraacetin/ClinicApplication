-- Extensions and shared helpers.
--
-- Diagnoses and session notes are not column-encrypted: the Patients screen runs
-- a server-side `ilike` search over the diagnosis, which an encrypted column
-- cannot serve. Encryption at rest is at the disk level (data directory and
-- backups); access is bounded by RLS and traced in audit_logs.

create extension if not exists pgcrypto with schema extensions;
-- The appointment overlap constraint uses EXCLUDE over uuid + tstzrange.
create extension if not exists btree_gist with schema extensions;
-- Trigram indexes for patient search (name, phone, diagnosis).
create extension if not exists pg_trgm with schema extensions;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

comment on function public.set_updated_at() is
  'Sets the updated_at column to now() on every UPDATE. Attached to each table as a before-update trigger.';
