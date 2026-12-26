-- supabase/tests/games_mixed_round_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Byttelag (migration 0284, #3209).
--
-- The game mode is stored, the format starts off, only the organiser decides
-- the setup, and the two guards from 0282 hold for this format too: it starts
-- with seat 1 to 4, and the four rows stand afterwards. Unlike a minicup it has
-- a withdrawal and its undo.
--
-- The guards are probed as the service role, since the start and the guest rows
-- are its writes and it passes every older rule. The minicup's own cases are in
-- games_mini_cup_test.sql and mini_cup_roster_and_confirmed_at_test.sql.
--
-- Every probe and its check are separate statements (#1910).
-- Depends on 0281, 0282 and 0284. Run via: supabase test db (see
-- supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

create or replace function torny_rls.mr_round() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000028b1'::uuid $$;
create or replace function torny_rls.mr_cup()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000028b2'::uuid $$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- ── 1. The game mode and the catalogue ───────────────────────────────────────
-- Two planned rounds made by active_id, a plain player.
select lives_ok(
  $$ insert into public.games (id, name, course_id, tee_box_id, status, game_mode, mode_config, created_by) values
       (torny_rls.mr_round(), 'MR round', torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'mixed_round',
        '{"kind":"mixed_round","withdrawal":"play_on"}', torny_rls.active_id()) $$,
  '1: mixed_round is a valid game mode'
);
select lives_ok(
  $$ insert into public.games (id, name, course_id, tee_box_id, status, game_mode, mode_config, created_by) values
       (torny_rls.mr_cup(), 'MR minicup', torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'mini_cup',
        '{"kind":"mini_cup","tie":"last_hole_won"}', torny_rls.active_id()) $$,
  '2: and mini_cup still is'
);
-- 0284 writes the whole list of formats again, so the list must still refuse.
select throws_ok(
  $$ update public.games set game_mode = 'not_a_format' where id = torny_rls.mr_round() $$,
  '23514',
  'new row for relation "games" violates check constraint "games_game_mode_check"',
  '3: a format that is not on the list is refused'
);
select throws_ok(
  $$ update public.games set hole_segment = 'front9', hole_to = 9 where id = torny_rls.mr_round() $$,
  '23514', null,
  '4: the round always has 18 holes'
);
select is(
  (select is_active from public.formats where slug = 'mixed_round'),
  false,
  '5: the format starts off'
);

insert into public.game_players (game_id, user_id, team_number, flight_number) values
  (torny_rls.mr_round(), torny_rls.admin_id(),      1, 1),
  (torny_rls.mr_round(), torny_rls.flightmate_id(), 2, 1),
  (torny_rls.mr_round(), torny_rls.submitted_id(),  3, 1),
  (torny_rls.mr_cup(),   torny_rls.admin_id(),      1, 1),
  (torny_rls.mr_cup(),   torny_rls.flightmate_id(), 2, 1),
  (torny_rls.mr_cup(),   torny_rls.submitted_id(),  3, 1);

-- ── 2. Who decides the setup ─────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.flightmate_id());
update public.games
   set mode_config = '{"kind":"mixed_round","withdrawal":"no_points"}'
 where id = torny_rls.mr_round();
update public.formats set is_active = true where slug = 'mixed_round';
select torny_rls.as_service();
select is(
  (select mode_config ->> 'withdrawal' from public.games where id = torny_rls.mr_round()),
  'play_on',
  '6: a player''s own write to the setup changes no row'
);
select is(
  (select is_active from public.formats where slug = 'mixed_round'),
  false,
  '7: a player cannot turn the format on'
);

select torny_rls.as_user(torny_rls.active_id());
update public.games
   set mode_config = '{"kind":"mixed_round","withdrawal":"no_points"}'
 where id = torny_rls.mr_round();
select torny_rls.as_service();
select is(
  (select mode_config ->> 'withdrawal' from public.games where id = torny_rls.mr_round()),
  'no_points',
  '8: the organiser''s write goes through, so the refusal above is about who writes'
);

select torny_rls.as_user(torny_rls.flightmate_id());
select throws_ok(
  $$ update public.game_players set team_number = 4
      where game_id = torny_rls.mr_round() and user_id = torny_rls.flightmate_id() $$,
  '42501', null,
  '9: a player cannot move to another seat'
);
select torny_rls.as_service();
select is(
  (select team_number::int from public.game_players
    where game_id = torny_rls.mr_round() and user_id = torny_rls.flightmate_id()),
  2,
  '10: and the seat stands'
);

-- ── 3. The start ─────────────────────────────────────────────────────────────
select throws_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mr_round() $$,
  'P0001', 'mini_cup_needs_four_seats',
  '11: the round does not start with three players'
);
select throws_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mr_cup() $$,
  'P0001', 'mini_cup_needs_four_seats',
  '12: nor does a minicup, whose trigger 0284 made anew'
);

insert into public.game_players (game_id, user_id, team_number, flight_number)
  values (torny_rls.mr_round(), torny_rls.outsider_id(), 3, 1);
select throws_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mr_round() $$,
  'P0001', 'mini_cup_needs_four_seats',
  '13: nor with two players in the same seat'
);

update public.game_players set team_number = 4
 where game_id = torny_rls.mr_round() and user_id = torny_rls.outsider_id();
insert into public.game_players (game_id, user_id)
  values (torny_rls.mr_round(), torny_rls.active_id());
select throws_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mr_round() $$,
  'P0001', 'mini_cup_needs_four_seats',
  '14: nor with a fifth player'
);

delete from public.game_players
 where game_id = torny_rls.mr_round() and user_id = torny_rls.active_id();
select lives_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mr_round() $$,
  '15: four players in seat 1 to 4 start'
);

-- ── 4. The roster of a started round ─────────────────────────────────────────
select throws_ok(
  $$ insert into public.game_players (game_id, user_id)
     values (torny_rls.mr_round(), torny_rls.withdrawn_id()) $$,
  'P0001', 'mini_cup_roster_locked',
  '16: no player is added once the round has started'
);
select throws_ok(
  $$ delete from public.game_players
      where game_id = torny_rls.mr_round() and user_id = torny_rls.flightmate_id() $$,
  'P0001', 'mini_cup_roster_locked',
  '17: nor removed'
);
select throws_ok(
  $$ update public.game_players set team_number = 1
      where game_id = torny_rls.mr_round() and user_id = torny_rls.flightmate_id() $$,
  'P0001', 'mini_cup_roster_locked',
  '18: nor moved to another seat'
);

update public.game_players set withdrawn_at = now()
 where game_id = torny_rls.mr_round() and user_id = torny_rls.flightmate_id();
select isnt(
  (select withdrawn_at from public.game_players
    where game_id = torny_rls.mr_round() and user_id = torny_rls.flightmate_id()),
  null,
  '19: a player can withdraw'
);
update public.game_players set withdrawn_at = null
 where game_id = torny_rls.mr_round() and user_id = torny_rls.flightmate_id();
select is(
  (select withdrawn_at from public.game_players
    where game_id = torny_rls.mr_round() and user_id = torny_rls.flightmate_id()),
  null,
  '20: and it can be undone'
);
select is(
  (select array_agg(team_number::int order by team_number) from public.game_players
    where game_id = torny_rls.mr_round()),
  array[1, 2, 3, 4],
  '21: the four seats stand through both'
);

update public.games set status = 'finished' where id = torny_rls.mr_round();
select throws_ok(
  $$ delete from public.game_players
      where game_id = torny_rls.mr_round() and user_id = torny_rls.flightmate_id() $$,
  'P0001', 'mini_cup_roster_locked',
  '22: no player is removed from a finished round'
);

select lives_ok(
  $$ delete from public.games where id = torny_rls.mr_round() $$,
  '23: a started round can be deleted as a whole'
);
select is(
  (select count(*)::int from public.game_players where game_id = torny_rls.mr_round()),
  0,
  '24: and its players go with it'
);

select * from finish();
rollback;
