-- supabase/tests/games_evening_reminder_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- «Minn gjengen på runden» (#2450, migration 0271): games.evening_reminder is
-- the organiser's switch, and nobody else's. No new policy: the switch rides on
-- «games creator update» and «games admin update».
--
--   1. a round inserted without the column has the switch on (default true)
--   2. the organiser turns it off for their own round                 → ok
--   3. …and it is stored
--   4. a player on the round who is not the organiser PATCHes it
--      (hostile PATCH, #440)                                           → 0 rows
--   5. …and the switch is still off
--   6. an outsider PATCHes it                                          → 0 rows
--   7. …and the switch is still off
--
-- Every probe and its check are separate statements (#1910).
-- Depends on 0271. Run via: supabase test db (see supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(7);

\ir fixtures/rls_helpers.psql

-- ── Scenario-local fixtures (er_ = evening reminder) ──────────────────────────
create or replace function torny_rls.er_round() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-245000000001'::uuid $$;

-- security definer: reads past RLS.
create or replace function torny_rls.er_switch_of(p_game uuid) returns boolean
  language sql security definer set search_path = '' as $$
    select evening_reminder from public.games where id = p_game;
$$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- ── Seed ──────────────────────────────────────────────────────────────────────
-- active_id organises a scheduled round; flightmate_id is a player on it.
select torny_rls.as_service();
select torny_rls.seed_active_game();

insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, scheduled_tee_off_at) values
  (torny_rls.er_round(), 'ER round', torny_rls.course_id(), torny_rls.tee_box_id(),
   'scheduled', 'stableford', torny_rls.active_id(), now() + interval '2 days');

insert into public.game_players (game_id, user_id, team_number, flight_number) values
  (torny_rls.er_round(), torny_rls.active_id(), 1, 1),
  (torny_rls.er_round(), torny_rls.flightmate_id(), 1, 1);

select is(torny_rls.er_switch_of(torny_rls.er_round()), true,
  'a round inserted without the column has the reminder on');

-- ═════════════════════════════════════════════════════════════════════════════
-- The organiser's switch
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.active_id());

select lives_ok(
  $$ update public.games set evening_reminder = false where id = torny_rls.er_round() $$,
  'the organiser CAN turn the reminder off for their own round'
);

select torny_rls.as_service();

select is(torny_rls.er_switch_of(torny_rls.er_round()), false,
  'the organiser''s switch is stored');

-- ═════════════════════════════════════════════════════════════════════════════
-- Nobody else's
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.flightmate_id());

select lives_ok(
  $$ update public.games set evening_reminder = true where id = torny_rls.er_round() $$,
  'a player''s PATCH runs without error (RLS matches 0 rows)'
);

select torny_rls.as_service();

select is(torny_rls.er_switch_of(torny_rls.er_round()), false,
  'the player''s PATCH left the switch off');

select torny_rls.as_user(torny_rls.outsider_id());

select lives_ok(
  $$ update public.games set evening_reminder = true where id = torny_rls.er_round() $$,
  'an outsider''s PATCH runs without error (RLS matches 0 rows)'
);

select torny_rls.as_service();

select is(torny_rls.er_switch_of(torny_rls.er_round()), false,
  'the outsider''s PATCH left the switch off');

select * from finish();
rollback;
