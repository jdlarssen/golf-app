-- supabase/tests/games_mini_cup_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Minicup (migration 0281, #3199).
--
-- The game mode is stored, the format starts off, and only the organiser
-- decides who meets whom: the draw is games.mode_config and the seat is
-- game_players.team_number. The rules are older than 0281; this file holds
-- them for the format that leans on them.
--
-- Fixtures: the rig's game, turned into a planned minicup with active_id in
-- seat 1 and flightmate_id in seat 2. admin_id created it. Planned, since 0282
-- locks every seat once a minicup has started.
--
-- Every probe and its check are separate statements (#1910).
-- Depends on 0281. Run via: supabase test db (see supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

\ir fixtures/rls_helpers.psql

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

select torny_rls.as_service();
select torny_rls.seed_active_game();

select lives_ok(
  $$ update public.games
        set game_mode = 'mini_cup', mode_config = '{"kind":"mini_cup","tie":"last_hole_won"}',
            status = 'scheduled', started_at = null
      where id = torny_rls.game_id() $$,
  'mini_cup is a valid game mode'
);

-- 0281 writes the whole list of formats again, so the list must still refuse.
select throws_ok(
  $$ update public.games set game_mode = 'not_a_format' where id = torny_rls.game_id() $$,
  '23514',
  'new row for relation "games" violates check constraint "games_game_mode_check"',
  'a format that is not on the list is refused'
);

select throws_ok(
  $$ update public.games set hole_segment = 'front9', hole_to = 9 where id = torny_rls.game_id() $$,
  '23514', null,
  'a minicup always has 18 holes'
);

select is(
  (select is_active from public.formats where slug = 'mini_cup'),
  false,
  'the format starts off'
);

update public.game_players set team_number = 1
 where game_id = torny_rls.game_id() and user_id = torny_rls.active_id();
update public.game_players set team_number = 2
 where game_id = torny_rls.game_id() and user_id = torny_rls.flightmate_id();

-- ── A player who is not the organiser ────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());

update public.games
   set mode_config = '{"kind":"mini_cup","tie":"fewest_strokes"}'
 where id = torny_rls.game_id();

update public.formats set is_active = true where slug = 'mini_cup';

select ok(
  not torny_rls.try_set_team_flight(torny_rls.active_id(), 4, 1),
  'a player cannot move to another seat'
);

select ok(
  not torny_rls.try_set_team_flight(torny_rls.flightmate_id(), 3, 1),
  'nor move another player'
);

select torny_rls.as_service();

select is(
  (select is_active from public.formats where slug = 'mini_cup'),
  false,
  'a player cannot turn the format on'
);
select is(
  (select mode_config ->> 'tie' from public.games where id = torny_rls.game_id()),
  'last_hole_won',
  'a player''s own write to the setup changes no row'
);
select is(
  (select team_number::int from public.game_players
    where game_id = torny_rls.game_id() and user_id = torny_rls.active_id()),
  1,
  'the player''s own seat stands'
);
select is(
  (select team_number::int from public.game_players
    where game_id = torny_rls.game_id() and user_id = torny_rls.flightmate_id()),
  2,
  'another player''s seat stands'
);

-- ── The organiser ────────────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.admin_id());

update public.games
   set mode_config = '{"kind":"mini_cup","tie":"fewest_strokes"}'
 where id = torny_rls.game_id();

select torny_rls.as_service();

select is(
  (select mode_config ->> 'tie' from public.games where id = torny_rls.game_id()),
  'fewest_strokes',
  'the organiser''s write goes through, so the refusal above is about who writes'
);

-- ── The admin turns the format on ────────────────────────────────────────────
select torny_rls.as_user(torny_rls.admin_id());

update public.formats set is_active = true where slug = 'mini_cup';

select torny_rls.as_service();

select is(
  (select is_active from public.formats where slug = 'mini_cup'),
  true,
  'an admin can turn the format on'
);

select * from finish();
rollback;
