# lib/cron — scheduled sweeps and how to read their health

> Written for #2246, after `succeeded` rows in `cron.job_run_details` were read as "the call reached Vercel" and a staging job's 401s were read as prod autostart being broken. Neither was true.

## The chain

pg_cron (every minute) → EXISTS gate in the job body → `net.http_post` (pg_net, async) → `POST /api/cron/*` on the prod apex → `requireCronAuth` (`lib/cron/auth.ts`) → the route's own query and work.

| Job | Migrations | Gate (the call only goes out when…) | Route |
|---|---|---|---|
| `start-scheduled-games` | 0094, 0146 (apex URL) | a `scheduled` game has `scheduled_tee_off_at` in the last 7 days | `app/api/cron/start-scheduled-games/route.ts` |
| `finish-pipeline-sweep` | 0170 | a finished non-cup, non-derived game has `finish_pipeline_at is null` | `app/api/cron/finish-pipeline/route.ts` |
| `delivery-reminder-sweep` (every 5 min) | 0192 | an active, non-derived game started in the last 2 days has a player with `submitted_at`, `withdrawn_at` and `deliver_reminder_sent_at` all null | `app/api/cron/delivery-reminder/route.ts` |
| `stale-game-reminder-sweep` (hourly, :17) | 0205 | an active game that is not a cup match or derived, has a `created_by`, started over 24 h ago and has `organizer_stale_reminder_sent_at is null` | `app/api/cron/stale-game-reminder/route.ts` |
| `league-round-reminder-sweep` (hourly, :41) | 0217 (stamps), 0218 | an open round (`opens_at <= now() < closes_at`) of an `active` league has `opening_notice_sent_at is null`, or `closing_reminder_sent_at is null` with under 48 h left. The gate does not know the clock: in quiet hours (22:00–07:00 Oslo) it still opens, and the route sends and stamps nothing (`dueNotices`, #2974) | `app/api/cron/league-round-reminder/route.ts` |
| `evening-before-sweep` (every 15 min) | 0241 (stamp), 0242, 0271 (switch + stamp), 0272 (gate) | the organiser's status: it is 18:00 or later in Oslo, and a scheduled game that is not a cup match, derived game or league flight, has a `created_by`, `organizer_evening_notice_sent_at is null`, tee-off on tomorrow's Oslo date, was created before 18:00 Oslo today, and has another non-guest, non-withdrawn player than the organiser. OR the players' reminder (#2450): it is 20:00 or later in Oslo, and a scheduled game that is not a cup match, derived game or league flight has `evening_reminder` on, `player_evening_reminder_sent_at is null`, tee-off on tomorrow's Oslo date, and was created at least 24 hours before its tee-off | `app/api/cron/evening-before/route.ts` (two passes) |
| `kavalkade-open-notice` (every 15 min, 09:00–11:45 Oslo on 24 December only) | 0260 (kind + unique index), 0261 | always: the schedule is the gate (12 calls a year). The route sends only from the opening (`isKavalkadeNoticeDue`, `lib/kavalkade/release.ts`) and for 48 hours, so the job's calls on 24 December 2027 send nothing | `app/api/cron/kavalkade-open/route.ts` |

`purge-rate-limit-buckets` (nightly, 03:23 UTC, migration 0251) is plain SQL with no HTTP call: it runs `public.purge_admin_action_rate_limit()`, which deletes rate-limit buckets older than 2 days. Like `purge-cron-run-history` it is scheduled only where `cron_secret` is in Vault (prod).

`/api/cron/product-update-digest` is not pg_cron: it is the one Vercel Cron in `vercel.json` (daily, GET). Both transports send the same `Authorization: Bearer <CRON_SECRET>`.

## Three signals — do not mix them up

1. **The gate ran:** `cron.job_run_details.status = 'succeeded'` only means the job's SQL ran. `return_message` tells you what it did: `'0 rows'` = nothing was due and no request was made; `'1 row'` = a request was queued (verified on staging 2026-09-27). A healthy prod job shows `'0 rows'` nearly all the time. The table only goes back 7 days: the nightly `purge-cron-run-history` job deletes older rows (0207, #2558), because the unpruned log once filled 596 MB of the 500 MB Free-plan database.
2. **The call went out and was answered:** `net._http_response` holds the real status codes, but it is not history. `pg_net.ttl` is 6 hours and old rows are purged when the worker next runs, so an empty or tiny table means "no calls lately", not "calls are failing".
3. **The game actually started or finished:** the data-level proof. This is the one to trust.

```sql
-- 1. Did the gate open?
select j.jobname, d.start_time, d.status, d.return_message
from cron.job_run_details d join cron.job j using (jobid)
where d.return_message <> '0 rows'
order by d.start_time desc limit 20;

-- 2. What did the route answer? (recent calls only: rows older than
--    pg_net.ttl go the next time pg_net sends something)
select id, created, status_code, left(content, 80) as body
from net._http_response order by id desc limit 20;

-- 3a. Start delay per scheduled game
select id, scheduled_tee_off_at, started_at, started_at - scheduled_tee_off_at as delay
from public.games
where scheduled_tee_off_at is not null and started_at is not null
order by scheduled_tee_off_at desc limit 20;

-- 3b. Finish-tail delay (the sweep catches what the finish action left behind).
--     Games finished before 0169 got a backfilled marker, so their
--     tail_delay means nothing - read only games finished after it.
select id, ended_at, finish_pipeline_at, finish_pipeline_at - ended_at as tail_delay
from public.games
where status = 'finished' and tournament_id is null and source_game_id is null
order by ended_at desc limit 20;
```

```sql
-- 3c. Delivery reminder (#2200): when each card was reminded, against its last
--     hole. Due 15 minutes after the last hole; the sweep runs every 5.
select gp.game_id, gp.user_id, gp.deliver_reminder_sent_at,
       (select max(s.updated_at) from public.scores s
         where s.game_id = gp.game_id and s.user_id = gp.user_id) as last_hole
from public.game_players gp join public.games g on g.id = gp.game_id
where g.status = 'active' and gp.deliver_reminder_sent_at is not null
order by gp.deliver_reminder_sent_at desc limit 20;
```

```sql
-- 3d. League round messages (#2638): when each round told its players it was
--     open, and reminded them before the deadline. The opening message comes
--     within the hour after opens_at, the reminder 47 to 48 hours before closes_at.
--     Nothing goes in quiet hours, 22:00-07:00 Oslo (#2974): a round that opens
--     at 00:00 is told at 07:41, and a reminder whose 48 hours pass at 23:59
--     goes at 07:41 the next morning (reminder_lead about 40 hours). The route's
--     answer counts the mails to players with no push device as `mailed`.
select l.name, r.sequence, r.opens_at, r.opening_notice_sent_at,
       r.closes_at, r.closing_reminder_sent_at,
       r.closes_at - r.closing_reminder_sent_at as reminder_lead
from public.league_rounds r join public.leagues l on l.id = r.league_id
where l.status = 'active'
order by r.closes_at desc limit 20;
```

```sql
-- 3e. The organiser's evening status (#2483): when each scheduled round told its
--     organiser, against its tee-off. Due from 18:00 Oslo the evening before;
--     the sweep runs every 15 minutes, so the stamp lands between 18:00 and 18:15
--     Oslo (later only for a round set up or moved that evening). Moving the
--     tee-off clears the stamp.
select id, name, scheduled_tee_off_at,
       organizer_evening_notice_sent_at at time zone 'Europe/Oslo' as told_oslo
from public.games
where organizer_evening_notice_sent_at is not null
order by organizer_evening_notice_sent_at desc limit 20;
```

```sql
-- 3g. The players' reminder the evening before (#2450): when each scheduled
--     round reminded its players, against its tee-off, and how many varsler
--     went. Due from 20:00 Oslo the evening before; the stamp lands between
--     20:00 and 20:15 Oslo (later only for a round moved that evening). A
--     round with nobody to remind is stamped with no varsler. Moving the
--     tee-off clears the stamp. The route's answer counts the players as
--     `reminded`.
select g.id, g.name, g.scheduled_tee_off_at,
       g.player_evening_reminder_sent_at at time zone 'Europe/Oslo' as reminded_oslo,
       (select count(*) from public.notifications n
         where n.kind = 'player_evening_reminder' and n.payload->>'game_id' = g.id::text) as varsler
from public.games g
where g.player_evening_reminder_sent_at is not null
order by g.player_evening_reminder_sent_at desc limit 20;
```

```sql
-- 3f. «Kavalkaden er klar» (#3043): one row per player and year, sent from
--     09:00 Oslo on 24 December. Counts only. The route's answer (sent,
--     skipped, mailed, failed) is logged as «[kavalkadeOpen] run done».
select count(*) as varsler,
       min(created_at) at time zone 'Europe/Oslo' as first_oslo,
       max(created_at) at time zone 'Europe/Oslo' as last_oslo
from public.notifications
where kind = 'kavalkade_open' and payload->>'year' = '2026';
```

A start within ~2 minutes of tee-off and a tail within ~1 minute of `ended_at` mean the chain works, whatever signals 1 and 2 look like. A reminder lands between 15 and 20 minutes after a card's last hole (in the one-ball formats the last hole sits on the captain's rows).

## Staging has no cron jobs (#2246)

Every job POSTs to a hardcoded prod URL with `cron_secret` from Vault. Only prod has that secret, and staging has no URL cron could reach (the staging app runs locally). 0188 unschedules the jobs wherever `cron_secret` is missing, so staging's `cron.job` is empty.

- A scheduled test game on staging starts when someone opens it (the game page's fallback), or when you POST the start route by hand.
- To test a sweep: run the app locally with your own `CRON_SECRET` and `curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/<route>`.

## The rule for new jobs

Wrap every `cron.schedule` in a migration in:

```sql
do $$
begin
  if exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform cron.schedule('<name>', '* * * * *', $job$ … $job$);
  end if;
end
$$;
```

`supabase/tests/cron_jobs_require_secret_test.sql` enforces it: the Migrations gate database has no secret, so any job a migration leaves in `cron.job` there turns the gate red.
