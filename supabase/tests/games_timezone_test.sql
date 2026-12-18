-- supabase/tests/games_timezone_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- The round's time zone (#3099, migration 0264): games.timezone and the
-- computed column tee_off_local(games).
--
--   1. a round inserted without a zone (app builds 16/17) gets Europe/Oslo
--   2. the organiser's round inserted with Asia/Dubai keeps it
--   3. a zone Postgres does not know (games_timezone_valid)            → 23514
--   4. an outsider PATCHes the zone (hostile PATCH, #440)              → 0 rows
--   5. …and the zone is unchanged
--   6. tee_off_local reads the tee-off on the round's clock            → 10:00
--   7. tee_off_local is null without a tee-off
--
-- Every probe and its check are separate statements (#1910).
-- Depends on 0264. Run via: supabase test db (see supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(7);

\ir fixtures/rls_helpers.psql

-- ── Scenario-local fixtures (tz_ = time zone) ─────────────────────────────────
create or replace function torny_rls.tz_oslo_game() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-309900000001'::uuid $$;
create or replace function torny_rls.tz_dubai_game() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-309900000002'::uuid $$;

-- security definer: reads past RLS.
create or replace function torny_rls.tz_zone_of(p_game uuid) returns text
  language sql security definer set search_path = '' as $$
    select timezone from public.games where id = p_game;
$$;

create or replace function torny_rls.tz_local_of(p_game uuid) returns text
  language sql security definer set search_path = '' as $$
    select public.tee_off_local(g) from public.games g where g.id = p_game;
$$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- ── Seed ──────────────────────────────────────────────────────────────────────
select torny_rls.as_service();
select torny_rls.seed_active_game();

-- A draft without a tee-off and without a zone, as today's app builds insert it.
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by) values
  (torny_rls.tz_oslo_game(), 'TZ Oslo', torny_rls.course_id(), torny_rls.tee_box_id(),
   'draft', 'solo_strokeplay', torny_rls.active_id());

select is(torny_rls.tz_zone_of(torny_rls.tz_oslo_game()), 'Europe/Oslo',
  'a round inserted without a zone gets Europe/Oslo');

-- ═════════════════════════════════════════════════════════════════════════════
-- The organiser's own insert carries the device's zone
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.active_id());

insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by,
                          scheduled_tee_off_at, timezone) values
  (torny_rls.tz_dubai_game(), 'TZ Dubai', torny_rls.course_id(), torny_rls.tee_box_id(),
   'draft', 'solo_strokeplay', torny_rls.active_id(), '2026-12-20T06:00:00Z', 'Asia/Dubai');

select torny_rls.as_service();

select is(torny_rls.tz_zone_of(torny_rls.tz_dubai_game()), 'Asia/Dubai',
  'the organiser''s round keeps the zone it was inserted with');

select torny_rls.as_user(torny_rls.active_id());

select throws_ok(
  $$ update public.games set timezone = 'Mars/Olympus' where id = torny_rls.tz_dubai_game() $$,
  '23514', null,
  'a zone Postgres does not know is refused (games_timezone_valid)'
);

-- ═════════════════════════════════════════════════════════════════════════════
-- Nobody else's PATCH reaches it
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.outsider_id());

select lives_ok(
  $$ update public.games set timezone = 'America/Los_Angeles' where id = torny_rls.tz_dubai_game() $$,
  'an outsider''s PATCH runs without error (RLS matches 0 rows)'
);

select torny_rls.as_service();

select is(torny_rls.tz_zone_of(torny_rls.tz_dubai_game()), 'Asia/Dubai',
  'the outsider''s PATCH left the zone at Asia/Dubai');

-- ═════════════════════════════════════════════════════════════════════════════
-- tee_off_local: the tee-off on the round's clock
-- ═════════════════════════════════════════════════════════════════════════════
select is(torny_rls.tz_local_of(torny_rls.tz_dubai_game()), '2026-12-20T10:00',
  'tee_off_local gives 10:00 for 06:00 UTC in Dubai');

select is(torny_rls.tz_local_of(torny_rls.tz_oslo_game()), null,
  'tee_off_local is null without a tee-off');

select * from finish();
rollback;
