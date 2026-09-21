-- Extensions and shared helpers.
--
-- DECISION NOTE — encryption at rest (docs/00-PROJE-GENEL.md § 7.3):
-- Diagnoses and session notes are sensitive fields. They are NOT encrypted at
-- the column level (pgcrypto), because the Patients screen runs a server-side
-- `ilike` search over the diagnosis (docs/02-MOBILE.md § 3.6) and an encrypted
-- column cannot be searched. Protection at rest is provided at the server level
-- instead: the Postgres data directory and the backups live on an encrypted
-- disk, the database port is closed to the outside, and all traffic runs over
-- TLS. Access is bounded by RLS and traceability by audit_logs.

create extension if not exists pgcrypto with schema extensions;
-- The appointment overlap constraint uses EXCLUDE over uuid + tstzrange.
create extension if not exists btree_gist with schema extensions;
-- Trigram indexes for patient search (name, phone, diagnosis).
create extension if not exists pg_trgm with schema extensions;

-- Shared trigger function that refreshes updated_at on every table.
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
