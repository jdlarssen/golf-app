-- supabase/tests/bundle_start_and_grouping_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- A round and the matches that read its strokes (#3174, migration 0283).
--
--   A. a game in a bundle is started by the server only.
--   E. side and flight in a bundle are changed by the server only.
--
-- active_id is the organiser: they made the cup and every game here, and have no
-- global admin. Every probe and its check are separate statements (#1910).
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(66);

\ir fixtures/rls_helpers.psql

create or replace function torny_rls.bs_cup()     returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000001'::uuid $$;
create or replace function torny_rls.bs_card()    returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000011'::uuid $$;
create or replace function torny_rls.bs_match()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000012'::uuid $$;
create or replace function torny_rls.bs_host()    returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000013'::uuid $$;
create or replace function torny_rls.bs_single()  returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000014'::uuid $$;
create or replace function torny_rls.bs_cupgame() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000015'::uuid $$;
create or replace function torny_rls.bs_plain()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000016'::uuid $$;
create or replace function torny_rls.bs_new()     returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000017'::uuid $$;
create or replace function torny_rls.bs_new_match() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000018'::uuid $$;

-- Read past RLS, so the caller's own view never decides a check.
create or replace function torny_rls.bs_status(p_game uuid) returns text
  language sql security definer set search_path = '' as $$
    select status::text from public.games where id = p_game;
$$;
create or replace function torny_rls.bs_place(p_game uuid) returns integer[]
  language sql security definer set search_path = '' as $$
    select array[team_number, flight_number]::integer[] from public.game_players
     where game_id = p_game and user_id = torny_rls.flightmate_id();
$$;
create or replace function torny_rls.bs_in_bundle(p_game uuid) returns boolean
  language sql security definer set search_path = '' as $$
    select public.game_in_bundle(p_game);
$$;

-- Everything planned, with active_id on side 1 and flightmate_id on side 2.
create or replace function torny_rls.bs_seed() returns void language plpgsql as $$
begin
  delete from public.games where tournament_id = torny_rls.bs_cup() or id in (torny_rls.bs_card(), torny_rls.bs_match(), torny_rls.bs_plain());
  delete from public.tournaments where id = torny_rls.bs_cup();
  insert into public.tournaments (id, name, team_1_name, team_2_name, status, created_by)
    values (torny_rls.bs_cup(), 'BS Cup', 'A', 'B', 'active', torny_rls.active_id());
  insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, tournament_id, is_round_card) values
    (torny_rls.bs_card(), 'BS card', torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'solo_strokeplay', torny_rls.active_id(), torny_rls.bs_cup(), true);
  insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, tournament_id) values
    (torny_rls.bs_host(),    'BS host',     torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'best_ball',         torny_rls.active_id(), torny_rls.bs_cup()),
    (torny_rls.bs_cupgame(), 'BS cup game', torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'singles_matchplay', torny_rls.active_id(), torny_rls.bs_cup()),
    (torny_rls.bs_plain(),   'BS plain',    torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'solo_strokeplay',   torny_rls.active_id(), null);
  insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, tournament_id, source_game_id) values
    (torny_rls.bs_match(),  'BS match',  torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'singles_matchplay', torny_rls.active_id(), torny_rls.bs_cup(), torny_rls.bs_card()),
    (torny_rls.bs_single(), 'BS single', torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'singles_matchplay', torny_rls.active_id(), torny_rls.bs_cup(), torny_rls.bs_host());
  insert into public.game_players (game_id, user_id, team_number, flight_number)
    select g.id, p.user_id, p.side, 1
      from public.games g
      cross join (values (torny_rls.active_id(), 1), (torny_rls.flightmate_id(), 2)) as p(user_id, side)
     where g.id in (torny_rls.bs_card(), torny_rls.bs_match(), torny_rls.bs_host(), torny_rls.bs_single(), torny_rls.bs_cupgame(), torny_rls.bs_plain());
end;
$$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

select torny_rls.as_service();
select torny_rls.seed_active_game();
select torny_rls.bs_seed();

-- ── Which games are in a bundle ─────────────────────────────────────────────
select ok(torny_rls.bs_in_bundle(torny_rls.bs_card()), 'a round card is in a bundle');
select ok(torny_rls.bs_in_bundle(torny_rls.bs_match()), 'a match that reads a round is in a bundle');
select ok(torny_rls.bs_in_bundle(torny_rls.bs_host()), 'a cup round that a match reads is in a bundle');
select ok(not torny_rls.bs_in_bundle(torny_rls.bs_cupgame()), 'an ordinary cup match is not');
select ok(not torny_rls.bs_in_bundle(torny_rls.bs_plain()), 'an ordinary round is not');

-- ── A. The start: the organiser ─────────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
select throws_ok($$ update public.games set status = 'active' where id = torny_rls.bs_card() $$, '42501', null,
  'the organiser does not start a round card');
select is(torny_rls.bs_status(torny_rls.bs_card()), 'scheduled', 'and it is still planned');
select throws_ok($$ update public.games set status = 'active' where id = torny_rls.bs_match() $$, '42501', null,
  'nor a match that reads a round');
select is(torny_rls.bs_status(torny_rls.bs_match()), 'scheduled', 'and it is still planned');
select throws_ok($$ update public.games set status = 'active' where id = torny_rls.bs_host() $$, '42501', null,
  'nor a round with a match on it');
select is(torny_rls.bs_status(torny_rls.bs_host()), 'scheduled', 'and it is still planned');
select lives_ok($$ update public.games set status = 'active' where id = torny_rls.bs_cupgame() $$,
  'the organiser starts an ordinary cup match');
select is(torny_rls.bs_status(torny_rls.bs_cupgame()), 'active', 'and it is started');
select lives_ok($$ update public.games set status = 'active' where id = torny_rls.bs_plain() $$,
  'the organiser starts an ordinary round');
select is(torny_rls.bs_status(torny_rls.bs_plain()), 'active', 'and it is started');

-- ── A. The server and a global admin ────────────────────────────────────────
select torny_rls.as_service();
select lives_ok($$ update public.games set status = 'active' where id = torny_rls.bs_card() $$,
  'the server starts a round card');
select is(torny_rls.bs_status(torny_rls.bs_card()), 'active', 'and it is started');
select torny_rls.as_user(torny_rls.admin_id());
select lives_ok($$ update public.games set status = 'active' where id = torny_rls.bs_match() $$,
  'a global admin starts a match');
select is(torny_rls.bs_status(torny_rls.bs_match()), 'active', 'and it is started');

-- ── A. The server starts a single and gives it its own scorecard ────────────
select torny_rls.as_service();
select lives_ok($$ update public.games set status = 'active', source_game_id = null where id = torny_rls.bs_single() $$,
  'the server starts a match and takes it off its round in the same write');
select is(torny_rls.bs_status(torny_rls.bs_single()), 'active', 'and it is started');
select ok(not torny_rls.bs_in_bundle(torny_rls.bs_single()), 'and it is a match of its own');

-- ── E. Side and flight: the organiser ───────────────────────────────────────
select torny_rls.bs_seed();
select torny_rls.as_user(torny_rls.active_id());
select throws_ok($$ update public.game_players set team_number = 1 where game_id = torny_rls.bs_card() and user_id = torny_rls.flightmate_id() $$,
  '42501', null, 'the organiser does not change the side on a round card');
select throws_ok($$ update public.game_players set flight_number = 2 where game_id = torny_rls.bs_card() and user_id = torny_rls.flightmate_id() $$,
  '42501', null, 'nor the flight');
select is(torny_rls.bs_place(torny_rls.bs_card()), array[2, 1], 'and the row is unchanged');
select throws_ok($$ update public.game_players set team_number = 1 where game_id = torny_rls.bs_match() and user_id = torny_rls.flightmate_id() $$,
  '42501', null, 'nor the side on a match that reads a round');
select throws_ok($$ update public.game_players set flight_number = 2 where game_id = torny_rls.bs_match() and user_id = torny_rls.flightmate_id() $$,
  '42501', null, 'nor the flight there');
select is(torny_rls.bs_place(torny_rls.bs_match()), array[2, 1], 'and the row is unchanged');
select throws_ok($$ update public.game_players set team_number = 1 where game_id = torny_rls.bs_host() and user_id = torny_rls.flightmate_id() $$,
  '42501', null, 'nor the side on a round with a match on it');
select throws_ok($$ update public.game_players set flight_number = 2 where game_id = torny_rls.bs_host() and user_id = torny_rls.flightmate_id() $$,
  '42501', null, 'nor the flight there');
select is(torny_rls.bs_place(torny_rls.bs_host()), array[2, 1], 'and the row is unchanged');
select lives_ok($$ update public.game_players set team_number = 2, flight_number = 1 where game_id = torny_rls.bs_card() and user_id = torny_rls.flightmate_id() $$,
  'writing the same side and flight again passes');
select is(torny_rls.bs_place(torny_rls.bs_card()), array[2, 1], 'and the row is as it was');
select lives_ok($$ update public.game_players set flight_number = 2 where game_id = torny_rls.bs_cupgame() and user_id = torny_rls.flightmate_id() $$,
  'the organiser moves a player in an ordinary cup match');
select is(torny_rls.bs_place(torny_rls.bs_cupgame()), array[2, 2], 'and the row is changed');
select lives_ok($$ update public.game_players set team_number = 1, flight_number = 2 where game_id = torny_rls.bs_plain() and user_id = torny_rls.flightmate_id() $$,
  'and in an ordinary round');
select is(torny_rls.bs_place(torny_rls.bs_plain()), array[1, 2], 'and the row is changed');

-- ── E. The server and a global admin ────────────────────────────────────────
select torny_rls.as_service();
select lives_ok($$ update public.game_players set flight_number = 2 where game_id = torny_rls.bs_card() and user_id = torny_rls.flightmate_id() $$,
  'the server moves a player on a round card');
select is(torny_rls.bs_place(torny_rls.bs_card()), array[2, 2], 'and the row is changed');
select torny_rls.as_user(torny_rls.admin_id());
select lives_ok($$ update public.game_players set flight_number = 3 where game_id = torny_rls.bs_card() and user_id = torny_rls.flightmate_id() $$,
  'and so does a global admin');
select is(torny_rls.bs_place(torny_rls.bs_card()), array[2, 3], 'and the row is changed');

-- ── What the organiser's own session still does ─────────────────────────────
select torny_rls.as_service();
select torny_rls.bs_seed();
update public.games set status = 'active' where id in (torny_rls.bs_card(), torny_rls.bs_match());

select torny_rls.as_user(torny_rls.active_id());
select lives_ok($$ update public.game_players set withdrawn_at = now() where game_id = torny_rls.bs_card() and user_id = torny_rls.flightmate_id() $$,
  'the organiser withdraws a player from a started cup round');
select ok((select withdrawn_at is not null from public.game_players
            where game_id = torny_rls.bs_card() and user_id = torny_rls.flightmate_id()), 'and the player is withdrawn');
select lives_ok($$ update public.games set status = 'active' where id = torny_rls.bs_card() $$,
  'the organiser writes active again on a round under way');
select lives_ok($$ update public.games set name = 'BS new name' where id = torny_rls.bs_card() $$,
  'the organiser gives the round a new name');
select is((select name from public.games where id = torny_rls.bs_card()), 'BS new name', 'and it has the name');
select lives_ok($$ update public.games set status = 'finished', ended_at = now() where id = torny_rls.bs_card() $$,
  'the organiser finishes the round');
select is(torny_rls.bs_status(torny_rls.bs_card()), 'finished', 'and it is finished');
select lives_ok($$ update public.games set status = 'finished', ended_at = now() where source_game_id = torny_rls.bs_card() $$,
  'and then its matches in one statement');
select is(torny_rls.bs_status(torny_rls.bs_match()), 'finished', 'and they are finished');

select lives_ok(
  $$ insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, tournament_id, is_round_card)
     values (torny_rls.bs_new(), 'BS new card', torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'solo_strokeplay', torny_rls.active_id(), torny_rls.bs_cup(), true) $$,
  'the organiser makes a round card');
select ok(torny_rls.bs_in_bundle(torny_rls.bs_new()), 'which is in a bundle before it has a match');
select lives_ok(
  $$ insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, tournament_id, source_game_id)
     values (torny_rls.bs_new_match(), 'BS new match', torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'singles_matchplay', torny_rls.active_id(), torny_rls.bs_cup(), torny_rls.bs_new()) $$,
  'and a match on it');
select lives_ok(
  $$ insert into public.game_players (game_id, user_id, team_number, flight_number) values
       (torny_rls.bs_new(), torny_rls.active_id(), 1, 1), (torny_rls.bs_new(), torny_rls.flightmate_id(), 2, 1),
       (torny_rls.bs_new_match(), torny_rls.active_id(), 1, 1), (torny_rls.bs_new_match(), torny_rls.flightmate_id(), 2, 1) $$,
  'and adds the players');
select is(torny_rls.bs_place(torny_rls.bs_new_match()), array[2, 1], 'who stand on their sides');
select lives_ok($$ delete from public.games where id in (torny_rls.bs_new(), torny_rls.bs_new_match()) $$,
  'and deletes the round and its matches in one statement');
select is((select count(*)::int from public.games where id in (torny_rls.bs_new(), torny_rls.bs_new_match())), 0,
  'and both are gone');

-- ── After the cup is deleted ────────────────────────────────────────────────
select lives_ok($$ delete from public.tournaments where id = torny_rls.bs_cup() $$, 'the organiser deletes the cup');
select is((select is_round_card from public.games where id = torny_rls.bs_card()), false,
  'the round card is an ordinary round');
select ok(not torny_rls.bs_in_bundle(torny_rls.bs_card()), 'and not in a bundle');
select ok(torny_rls.bs_in_bundle(torny_rls.bs_match()), 'the match that reads it still is');

-- ── Who may ask ─────────────────────────────────────────────────────────────
select throws_ok($$ select public.game_in_bundle(torny_rls.bs_card()) $$, '42501', null,
  'a signed-in user does not call the helper');
select torny_rls.as_service();
select ok(not has_function_privilege('anon', 'public.game_in_bundle(uuid)', 'execute'), 'nor does anon');
select ok(not has_function_privilege('authenticated', 'public.guard_games_bundle_start()', 'execute'), 'the start guard is not callable');
select ok(not has_function_privilege('authenticated', 'public.guard_game_players_bundle_grouping()', 'execute'), 'nor the grouping guard');
select ok((select bool_and(prosecdef) from pg_proc
            where oid in ('public.guard_games_bundle_start()'::regprocedure, 'public.guard_game_players_bundle_grouping()'::regprocedure)),
  'both guards read past the caller''s own view');

select * from finish();
rollback;
