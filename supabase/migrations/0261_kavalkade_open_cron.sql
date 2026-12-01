-- 0261_kavalkade_open_cron.sql
-- =============================================================================
-- #3043 - the sweep that sends «Kavalkaden er klar» (kind 'kavalkade_open',
-- 0260) to every player with a Kavalkade to open, on the morning it opens.
--
-- When: every 15 minutes from 09:00 to 11:45 Oslo time on 24 December, which
-- is '*/15 8-10 24 12 *' in UTC (pg_cron runs in UTC, and Oslo is UTC+1 in
-- December). That is 12 runs. The first sends; the rest send to whoever the
-- first missed (a failed insert, a run cut short), because the route reads
-- who already has the row. The time is the orchestrator's choice 01.12.2026
-- (contract on #3043): during the day, so quiet hours never hold the push.
--
-- No data gate in the job, unlike 0218 and 0242: the schedule itself is the
-- gate (12 calls a year), and the rule for who gets the varsel and when it is
-- due lives in the route (app/api/cron/kavalkade-open/route.ts, with the
-- opening time from lib/kavalkade/release.ts). A copy of either here would be
-- trap 4. The route sends only in the first 48 hours after the opening, so
-- the job sends nothing on 24 December 2027, although it still fires then.
--
-- Order: the route must be deployed by 24 December, or the 12 calls are 404s.
-- The code is due on main by 20 December, so applying this before the deploy
-- is safe. 0260 (the kind) must be on first.
--
-- #2246 / 0188: every cron.schedule is wrapped in a check that cron_secret
-- exists in Vault. Only prod has it. Staging and the Migrations gate database
-- have none, so there this migration schedules nothing and is a ledger-only
-- no-op (supabase/tests/cron_jobs_require_secret_test.sql keeps it that way).
-- To test the sweep on staging, run the app locally with your own CRON_SECRET
-- and POST /api/cron/kavalkade-open by hand (lib/cron/AGENTS.md).
--
-- cron.schedule upserts on the job name, so this migration is re-runnable.
-- =============================================================================

do $do$
begin
  if exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform cron.schedule(
      'kavalkade-open-notice',
      '*/15 8-10 24 12 *',
      $job$
      -- Apex, not www: www 308-redirects at the Vercel edge and pg_net does
      -- not follow redirects (0146).
      select net.http_post(
        url := 'https://tornygolf.no/api/cron/kavalkade-open',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (
            select decrypted_secret from vault.decrypted_secrets
            where name = 'cron_secret'
          )
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      ) as request_id;
      $job$
    );
  end if;
end
$do$;
