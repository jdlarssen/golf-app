-- supabase/tests/mini_cup_roster_and_confirmed_at_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- A started minicup has four seats, and the database sets the time a player
-- confirmed (migration 0282, #3199).
--
-- Rules 1 and 2 are probed as the service role, since the start and the guest
-- rows are its writes and it passes every older rule. Rule 3 is probed as a
-- signed-in player, as an organiser who is no admin, and as an admin.
--
-- Two connections at once cannot be tested here. Case 6 holds the half that
-- can: a roster write before the start locks the game row.
--
-- Every probe and its check are separate statements (#1910).
-- Depends on 0282. Run via: supabase test db (see supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;
create extension if not exists pgrowlocks with schema extensions;

select plan(36);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

create or replace function torny_rls.mc_cup()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000028a1'::uuid $$;
create or replace function torny_rls.mc_other() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000028a2'::uuid $$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- Two planned rounds made by active_id, a plain player.
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, mode_config, created_by) values
  (torny_rls.mc_cup(),   'MC minicup', torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'mini_cup',
   '{"kind":"mini_cup","tie":"last_hole_won"}', torny_rls.active_id()),
  (torny_rls.mc_other(), 'MC skins',   torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'skins',
   '{"kind":"skins"}', torny_rls.active_id());

insert into public.game_players (game_id, user_id, team_number, flight_number) values
  (torny_rls.mc_cup(), torny_rls.admin_id(),      1, 1),
  (torny_rls.mc_cup(), torny_rls.flightmate_id(), 2, 1),
  (torny_rls.mc_cup(), torny_rls.submitted_id(),  3, 1),
  (torny_rls.mc_other(), torny_rls.admin_id(),      null, 1),
  (torny_rls.mc_other(), torny_rls.flightmate_id(), null, 1),
  (torny_rls.mc_other(), torny_rls.submitted_id(),  null, 1);

-- ── 1. The start ─────────────────────────────────────────────────────────────
select throws_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mc_cup() $$,
  'P0001', 'mini_cup_needs_four_seats',
  '1: a minicup with three players does not start'
);

insert into public.game_players (game_id, user_id, team_number, flight_number)
  values (torny_rls.mc_cup(), torny_rls.outsider_id(), 3, 1);
select throws_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mc_cup() $$,
  'P0001', 'mini_cup_needs_four_seats',
  '2: nor with two players in the same seat'
);

update public.game_players set team_number = null, flight_number = null
 where game_id = torny_rls.mc_cup() and user_id = torny_rls.outsider_id();
select throws_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mc_cup() $$,
  'P0001', 'mini_cup_needs_four_seats',
  '3: nor with a player who has no seat'
);

update public.game_players set team_number = 4, flight_number = 1
 where game_id = torny_rls.mc_cup() and user_id = torny_rls.outsider_id();
insert into public.game_players (game_id, user_id)
  values (torny_rls.mc_cup(), torny_rls.active_id());
select throws_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mc_cup() $$,
  'P0001', 'mini_cup_needs_four_seats',
  '4: nor with a fifth player'
);

select lives_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mc_other() $$,
  '5: another format starts with three players and no seats'
);

-- ── 2. The roster ────────────────────────────────────────────────────────────
-- A share lock is what the start's update waits for. The weaker lock a foreign
-- key takes when a player is added (key share) would let it through. pgrowlocks
-- writes «Share» when the row has several locks and «For Share» when it has one.
delete from public.game_players
 where game_id = torny_rls.mc_cup() and user_id = torny_rls.active_id();
select ok(
  (select l.modes && array['Share', 'For Share'] from extensions.pgrowlocks('public.games') l
     join public.games g on g.ctid = l.locked_row
    where g.id = torny_rls.mc_cup()),
  '6: a roster write before the start locks the game row'
);

-- The fifth is back, and withdrawn: they hold no seat.
insert into public.game_players (game_id, user_id, withdrawn_at)
  values (torny_rls.mc_cup(), torny_rls.active_id(), now());
select lives_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mc_cup() $$,
  '7: four players in seat 1 to 4 start, and one who withdrew does not count'
);

select throws_ok(
  $$ delete from public.game_players
      where game_id = torny_rls.mc_cup() and user_id = torny_rls.flightmate_id() $$,
  'P0001', 'mini_cup_roster_locked',
  '8: a player is not removed once the minicup has started'
);
select throws_ok(
  $$ insert into public.game_players (game_id, user_id)
     values (torny_rls.mc_cup(), torny_rls.withdrawn_id()) $$,
  'P0001', 'mini_cup_roster_locked',
  '9: nor added'
);
select throws_ok(
  $$ update public.game_players set team_number = 2
      where game_id = torny_rls.mc_cup() and user_id = torny_rls.outsider_id() $$,
  'P0001', 'mini_cup_roster_locked',
  '10: nor moved to another seat'
);
select throws_ok(
  $$ update public.game_players set user_id = torny_rls.withdrawn_id()
      where game_id = torny_rls.mc_cup() and user_id = torny_rls.outsider_id() $$,
  'P0001', 'mini_cup_roster_locked',
  '11: nor swapped for another person'
);
select throws_ok(
  $$ insert into public.game_players (game_id, user_id, team_number, flight_number)
     values (torny_rls.mc_cup(), torny_rls.outsider_id(), 1, 1)
     on conflict (game_id, user_id) do update set team_number = excluded.team_number $$,
  'P0001', 'mini_cup_roster_locked',
  '12: nor moved through an upsert'
);
select lives_ok(
  $$ insert into public.game_players (game_id, user_id, team_number, flight_number, tee_gender)
     values (torny_rls.mc_cup(), torny_rls.outsider_id(), 4, 1, 'ladies')
     on conflict (game_id, user_id) do update
       set team_number = excluded.team_number, tee_gender = excluded.tee_gender $$,
  '13: an upsert that keeps the seat goes through (the guest rows)'
);
select lives_ok(
  $$ update public.game_players set withdrawn_at = now()
      where game_id = torny_rls.mc_cup() and user_id = torny_rls.outsider_id() $$,
  '14: withdrawn_at can be set, as when an account is deleted'
);
select is(
  (select array_agg(team_number::int order by team_number) from public.game_players
    where game_id = torny_rls.mc_cup() and team_number is not null),
  array[1, 2, 3, 4],
  '15: and the four seats stand'
);

select lives_ok(
  $$ delete from public.game_players
      where game_id = torny_rls.mc_other() and user_id = torny_rls.submitted_id() $$,
  '16: another format keeps the rules it had'
);

select lives_ok(
  $$ delete from public.games where id = torny_rls.mc_cup() $$,
  '17: a started minicup can be deleted as a whole'
);
select is(
  (select count(*)::int from public.game_players where game_id = torny_rls.mc_cup()),
  0,
  '18: and its players go with it'
);

-- ── 3. When a player confirmed ───────────────────────────────────────────────
-- now() is the time this transaction began, the same in every statement.
select torny_rls.as_user(torny_rls.flightmate_id());
update public.game_players set accepted_at = '2020-01-01'
 where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id();
select torny_rls.as_service();
select is(
  (select accepted_at from public.game_players
    where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id()),
  now(),
  '19: a player who confirms with an early time gets the server''s time'
);

update public.game_players set accepted_at = '2026-01-01'
 where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id();
select is(
  (select accepted_at from public.game_players
    where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id()),
  '2026-01-01'::timestamptz,
  '20: the service role''s own stamp is kept'
);

select torny_rls.as_user(torny_rls.flightmate_id());
update public.game_players set accepted_at = '2020-01-01'
 where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id();
select torny_rls.as_service();
select is(
  (select accepted_at from public.game_players
    where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id()),
  '2026-01-01'::timestamptz,
  '21: a second confirmation does not move the first'
);

-- The organiser's own insert when the round is made, and a player they add.
update public.games set status = 'scheduled' where id = torny_rls.mc_other();
delete from public.game_players
 where game_id = torny_rls.mc_other()
   and user_id in (torny_rls.flightmate_id(), torny_rls.admin_id());
select torny_rls.as_user(torny_rls.active_id());
select lives_ok(
  $$ insert into public.game_players (game_id, user_id, flight_number, accepted_at) values
       (torny_rls.mc_other(), torny_rls.active_id(),     1, '2020-01-01'),
       (torny_rls.mc_other(), torny_rls.flightmate_id(), 1, null) $$,
  '22: the organiser puts themself and another player on the round'
);
select torny_rls.as_service();
select is(
  (select accepted_at from public.game_players
    where game_id = torny_rls.mc_other() and user_id = torny_rls.active_id()),
  now(),
  '23: the organiser''s own row gets the server''s time'
);
select is(
  (select accepted_at from public.game_players
    where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id()),
  null,
  '24: the other player is still unconfirmed'
);

select torny_rls.as_user(torny_rls.flightmate_id());
update public.game_players set accepted_at = '2099-01-01'
 where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id();
select torny_rls.as_service();
select is(
  (select accepted_at from public.game_players
    where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id()),
  now(),
  '25: a phone whose clock is ahead gets the server''s time too'
);

-- An admin confirms for themself, and writes another player's row.
update public.game_players set accepted_at = null
 where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id();
insert into public.game_players (game_id, user_id) values (torny_rls.mc_other(), torny_rls.admin_id());
select torny_rls.as_user(torny_rls.admin_id());
update public.game_players set accepted_at = '2020-01-01'
 where game_id = torny_rls.mc_other() and user_id in (torny_rls.admin_id(), torny_rls.flightmate_id());
select torny_rls.as_service();
select is(
  (select accepted_at from public.game_players
    where game_id = torny_rls.mc_other() and user_id = torny_rls.admin_id()),
  now(),
  '26: an admin who confirms their own seat gets the server''s time'
);
select is(
  (select accepted_at from public.game_players
    where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id()),
  '2020-01-01'::timestamptz,
  '27: the time an admin writes for another player is kept'
);

-- An organiser is no admin: the time on a player's row is not theirs to pick.
update public.game_players set accepted_at = null
 where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id();
select torny_rls.as_user(torny_rls.active_id());
update public.game_players set accepted_at = '2020-01-01'
 where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id();
select torny_rls.as_service();
select is(
  (select accepted_at from public.game_players
    where game_id = torny_rls.mc_other() and user_id = torny_rls.flightmate_id()),
  now(),
  '28: an organiser who writes a player''s time gets the server''s time'
);

-- ── 1 and 2 again: the other ways to a started minicup ──────────────────────
select throws_ok(
  $$ insert into public.games (id, name, course_id, tee_box_id, status, game_mode, mode_config, created_by)
     values ('00000000-0000-4000-a000-0000000028a3', 'MC straight in', torny_rls.course_id(),
             torny_rls.tee_box_id(), 'active', 'mini_cup',
             '{"kind":"mini_cup","tie":"last_hole_won"}', torny_rls.active_id()) $$,
  'P0001', 'mini_cup_needs_four_seats',
  '29: a minicup is not added as a round in progress'
);

update public.games set status = 'active' where id = torny_rls.mc_other();
select throws_ok(
  $$ update public.games set game_mode = 'mini_cup', mode_config = '{"kind":"mini_cup","tie":"last_hole_won"}'
      where id = torny_rls.mc_other() $$,
  'P0001', 'mini_cup_needs_four_seats',
  '30: a round in progress without four seats does not become a minicup'
);
update public.games set status = 'finished' where id = torny_rls.mc_other();
select throws_ok(
  $$ update public.games set game_mode = 'mini_cup', mode_config = '{"kind":"mini_cup","tie":"last_hole_won"}'
      where id = torny_rls.mc_other() $$,
  'P0001', 'mini_cup_needs_four_seats',
  '31: nor does a finished one, which could then be reopened'
);

insert into public.games (id, name, course_id, tee_box_id, status, game_mode, mode_config, created_by) values
  (torny_rls.mc_cup(), 'MC minicup', torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'mini_cup',
   '{"kind":"mini_cup","tie":"last_hole_won"}', torny_rls.active_id());
insert into public.game_players (game_id, user_id, team_number, flight_number) values
  (torny_rls.mc_cup(), torny_rls.withdrawn_id(),  1, 1),
  (torny_rls.mc_cup(), torny_rls.flightmate_id(), 2, 1),
  (torny_rls.mc_cup(), torny_rls.submitted_id(),  3, 1),
  (torny_rls.mc_cup(), torny_rls.outsider_id(),   4, 1);
update public.games set status = 'active' where id = torny_rls.mc_cup();
select throws_ok(
  $$ update public.game_players set game_id = torny_rls.mc_other()
      where game_id = torny_rls.mc_cup() and user_id = torny_rls.outsider_id() $$,
  'P0001', 'mini_cup_roster_locked',
  '32: a player is not moved out of a started minicup to another round'
);
select throws_ok(
  $$ update public.game_players set game_id = torny_rls.mc_cup()
      where game_id = torny_rls.mc_other() and user_id = torny_rls.admin_id() $$,
  'P0001', 'mini_cup_roster_locked',
  '33: nor into it'
);

update public.game_players set withdrawn_at = now()
 where game_id = torny_rls.mc_cup() and user_id = torny_rls.outsider_id();
update public.games set status = 'finished' where id = torny_rls.mc_cup();
select is(
  (select status::text from public.games where id = torny_rls.mc_cup()),
  'finished',
  '34: a minicup a player withdrew from can be finished'
);
select throws_ok(
  $$ delete from public.game_players
      where game_id = torny_rls.mc_cup() and user_id = torny_rls.flightmate_id() $$,
  'P0001', 'mini_cup_roster_locked',
  '35: a player is not removed from a finished minicup'
);
select lives_ok(
  $$ update public.games set status = 'active' where id = torny_rls.mc_cup() $$,
  '36: and it can be reopened with three players left in it'
);

select * from finish();
rollback;
