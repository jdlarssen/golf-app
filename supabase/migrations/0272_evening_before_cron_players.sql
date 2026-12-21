-- 0272_evening_before_cron_players.sql
-- =============================================================================
-- #2450 - the sweep the evening before (`evening-before-sweep`, 0242) also
-- calls for the players' reminder: from 20:00 Oslo the evening before a
-- scheduled round, every player on the list hears time, course, tee and
-- flight (`player_evening_reminder`, the owner's answer 2026-12-21: «Ja, kl.
-- 20.00»). Same job, same route (/api/cron/evening-before), a second pass. The
-- organiser's own status at 18:00 is unchanged.
--
-- !! APPLY AFTER THE CODE DEPLOY, NEVER BEFORE. Until the route has the
-- players' pass, a call at 20:00 for a round only the players' gate sees would
-- run the organiser's pass and send nothing. Same apply-after-deploy rule as
-- 0242. 0271 (the switch and the claim column this gate reads) must be on
-- first.
--
-- The gate is the organiser's gate from 0242 OR the players' gate below. The
-- organiser's half is 0242's text unchanged.
--
-- ONE RULE, THREE PLACES (AGENTS.md trap #4), for each half.
-- The organiser's: `isEveningNoticeDue` in lib/games/eveningBeforeRules.ts,
-- the route's first candidate query, and the first half below (0242 lists the
-- predicates; EVENING_NOTICE_HOUR is 18).
-- The players': `isPlayerReminderDue` in lib/games/eveningBeforeRules.ts, the
-- route's second candidate query (app/api/cron/evening-before/route.ts), and
-- the second half below. Change one predicate, change all three in the same
-- commit (PLAYER_REMINDER_HOUR is 20; eveningBeforeRules.test.ts reads both
-- hours here):
--   games.status = 'scheduled'                  the round is set up, not begun
--   games.evening_reminder                      the organiser's switch is on
--   games.tournament_id is null                 not a cup match
--   games.source_game_id is null                not a derived game
--   games.league_round_id is null               not a league flight
--   games.player_evening_reminder_sent_at is null   once per round
--   tee-off on tomorrow's Oslo date             the evening before
--   Oslo clock at or after 20:00                the reminder is due
--   created_at at least 24 hours before the     a round set up less than a
--   tee-off                                     day before gets none
-- The gate does not read the list: a round with nobody to remind is stamped by
-- the route and leaves the gate.
--
-- #2246 / 0188: every cron.schedule is wrapped in a check that cron_secret
-- exists in Vault. Only prod has it. Staging and the Migrations gate database
-- have none, so there this migration schedules nothing and is a ledger-only
-- no-op (supabase/tests/cron_jobs_require_secret_test.sql keeps it that way).
-- To test the sweep on staging, run the app locally with your own CRON_SECRET
-- and POST /api/cron/evening-before by hand (lib/cron/AGENTS.md).
--
-- cron.schedule upserts on the job name, so this replaces 0242's job and is
-- re-runnable.
-- =============================================================================

do $do$
begin
  if exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform cron.schedule(
      'evening-before-sweep',
      '*/15 * * * *',
      $job$
      -- Apex, not www: www 308-redirects at the Vercel edge and pg_net does
      -- not follow redirects (0146).
      select net.http_post(
        url := 'https://tornygolf.no/api/cron/evening-before',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (
            select decrypted_secret from vault.decrypted_secrets
            where name = 'cron_secret'
          )
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      ) as request_id
      where (
        extract(hour from now() at time zone 'Europe/Oslo') >= 18
        and exists (
          select 1
          from public.games g
          where g.status = 'scheduled'
            and g.tournament_id is null
            and g.source_game_id is null
            and g.league_round_id is null
            and g.created_by is not null
            and g.organizer_evening_notice_sent_at is null
            and (g.scheduled_tee_off_at at time zone 'Europe/Oslo')::date
                = (now() at time zone 'Europe/Oslo')::date + 1
            and g.created_at
                < ((now() at time zone 'Europe/Oslo')::date + time '18:00') at time zone 'Europe/Oslo'
            and exists (
              select 1
              from public.game_players gp
              join public.users u on u.id = gp.user_id
              where gp.game_id = g.id
                and gp.user_id <> g.created_by
                and gp.withdrawn_at is null
                and not u.is_guest
            )
        )
      ) or (
        extract(hour from now() at time zone 'Europe/Oslo') >= 20
        and exists (
          select 1
          from public.games g
          where g.status = 'scheduled'
            and g.evening_reminder
            and g.tournament_id is null
            and g.source_game_id is null
            and g.league_round_id is null
            and g.player_evening_reminder_sent_at is null
            and (g.scheduled_tee_off_at at time zone 'Europe/Oslo')::date
                = (now() at time zone 'Europe/Oslo')::date + 1
            and g.created_at <= g.scheduled_tee_off_at - interval '24 hours'
        )
      );
      $job$
    );
  end if;
end
$do$;
