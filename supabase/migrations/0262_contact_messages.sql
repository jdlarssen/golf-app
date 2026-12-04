-- 0262_contact_messages.sql
-- =============================================================================
-- #3074 - an e-mail to «Kontakt oss» (CONTACT_EMAIL, lib/legal/terms.ts)
-- becomes a private row that only admins read and answer.
--
-- Resend receives the e-mail and calls app/api/inbound/kontakt with a signed
-- webhook. The route fetches the text and inserts one row here with the
-- service role (getAdminClient), so there is no insert policy: no signed-in
-- user ever writes a row. Admins read, answer, mark handled and delete in
-- /admin/henvendelser.
--
-- The sender is often not a Tørny user, so the row has no user_id, and
-- anonymize_user() leaves the table alone. handled_by only points at the
-- admin who handled it (kept_no_pii in users_anonymize_fk_coverage_test.sql).
-- Every row is deleted 6 months after it came in (owner decision 04.12.2026),
-- by the nightly job at the end of this file.
--
-- Length caps: the same numbers live in lib/contact/limits.ts, and
-- lib/contact/limits.test.ts reads this file to keep the two in step
-- (AGENTS.md trap 4). The route cuts the text to fit before the insert.
--
-- resend_email_id is unique: Resend sends the webhook again when the route
-- fails, and the route inserts with on conflict do nothing, so a retry never
-- makes a second row or a second GitHub issue.
--
-- Apply before the web code that reads the table: «Trenger deg» counts the
-- open rows and shows a section error if the table is missing.
-- =============================================================================

create table public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  resend_email_id text not null unique,
  message_id text,
  from_address text not null,
  from_name text,
  subject text,
  body_text text not null,
  attachment_count integer not null default 0,
  received_at timestamptz not null,
  github_issue_number integer,
  handled_at timestamptz,
  handled_by uuid references public.users(id) on delete set null,
  reply_text text,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  constraint contact_messages_subject_length
    check (subject is null or char_length(subject) <= 300),
  constraint contact_messages_body_length
    check (char_length(body_text) <= 20000),
  constraint contact_messages_reply_length
    check (reply_text is null or char_length(reply_text) <= 5000),
  constraint contact_messages_attachment_count
    check (attachment_count >= 0)
);

comment on table public.contact_messages is
  '#3074: e-mail sent to «Kontakt oss». The inbound route inserts with the '
  'service role; only admins read, answer, handle and delete. Deleted 6 '
  'months after received_at by the purge-contact-messages job.';

-- «Trenger deg» counts the open rows and shows the oldest.
create index contact_messages_open_idx on public.contact_messages (received_at desc)
  where handled_at is null;

alter table public.contact_messages enable row level security;

create policy "contact_messages admin select" on public.contact_messages
  for select to authenticated
  using (public.is_admin());

create policy "contact_messages admin update" on public.contact_messages
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "contact_messages admin delete" on public.contact_messages
  for delete to authenticated
  using (public.is_admin());

revoke all on public.contact_messages from anon;
revoke insert, truncate, references, trigger on public.contact_messages from authenticated;

-- ── The 6-month purge ────────────────────────────────────────────────────────
-- Scheduled like purge-cron-run-history (0207): only where cron_secret is in
-- Vault, which is prod (#2246, 0188). Staging and the Migrations gate keep an
-- empty cron.job (supabase/tests/cron_jobs_require_secret_test.sql). The job
-- calls no URL, so it needs no secret itself; the guard is the rule for every
-- job.
--
-- Cadence: '27 2 * * *', 02:27 UTC nightly. Minute 27 keeps it off the minutes
-- the other sweeps share.
--
-- cron.schedule upserts on the job name, so this migration is re-runnable.

do $do$
begin
  if exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform cron.schedule(
      'purge-contact-messages',
      '27 2 * * *',
      $job$delete from public.contact_messages where received_at < now() - interval '6 months'$job$
    );
  end if;
end
$do$;
