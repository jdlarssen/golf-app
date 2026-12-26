-- supabase/tests/cup_organiser_round_card_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- The organiser of a cup and its round cards (#3174, 0276): who reads one and
-- keeps score on it without playing, the groups of the participants, and guests
-- in a cup with two organisers.
--
-- outsider_id made the cup and is not on the card. flightmate_id is on it and
-- runs nothing at first. The fixture game stands in for the round card.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(38);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

create or replace function torny_rls.cup_id() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000f0'::uuid $$;
create or replace function torny_rls.guest_id() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000006b2'::uuid $$;

insert into public.tournaments (id, name, team_1_name, team_2_name, created_by)
  values (torny_rls.cup_id(), 'RLS Test Cup', 'A', 'B', torny_rls.outsider_id());
update public.games
   set tournament_id = torny_rls.cup_id(), is_round_card = true
 where id = torny_rls.game_id();

select torny_rls.seed_score(torny_rls.active_id(), 1);
select torny_rls.seed_score(torny_rls.submitted_id(), 1);
select torny_rls.seed_score(torny_rls.withdrawn_id(), 1);
insert into public.scoring_links (id, game_id, link_key)
  values ('00000000-0000-4000-a000-0000000000f2', torny_rls.game_id(), repeat('a', 27));
update public.scores set scoring_link_id = '00000000-0000-4000-a000-0000000000f2'
 where game_id = torny_rls.game_id();

-- ── Reading ─────────────────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.outsider_id());
select is((select count(*)::int from public.games where id = torny_rls.game_id()), 1,
  'the organiser reads the round card');
select is((select count(*)::int from public.game_players where game_id = torny_rls.game_id()), 5,
  'and everyone on it');
select is((select name from public.users where id = torny_rls.active_id()), 'RLS Active',
  'and their names');
select is((select count(*)::int from public.scores
            where game_id = torny_rls.game_id() and scoring_link_id is not null), 3,
  'and the strokes, with the marker for the link');

-- ── Writing ─────────────────────────────────────────────────────────────────
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 2), 'the organiser writes a stroke');
select ok(torny_rls.try_update_score(torny_rls.active_id(), 1), 'and corrects one from the link');
select is((select scoring_link_id from public.scores
            where game_id = torny_rls.game_id() and user_id = torny_rls.active_id() and hole_number = 1),
  null, 'which is then no longer marked as from the link');
select is((select was_applied from public.upsert_score_if_newer(
            torny_rls.game_id(), torny_rls.flightmate_id(), 1, 5, torny_rls.outsider_id(), now())), true,
  'the app''s own way of writing works too');

select ok(not torny_rls.try_insert_score(torny_rls.submitted_id(), 2), 'a delivered card takes no new stroke');
select ok(not torny_rls.try_update_score(torny_rls.submitted_id(), 1), 'and no correction');
select ok(not torny_rls.try_insert_score(torny_rls.withdrawn_id(), 2), 'a withdrawn player takes no new stroke');
select ok(not torny_rls.try_update_score(torny_rls.withdrawn_id(), 1), 'and no correction');
select throws_ok(
  format($q$insert into public.scores (game_id, user_id, hole_number, strokes, entered_by, client_updated_at)
            values (%L, %L, 3, 4, %L, now())$q$,
         torny_rls.game_id(), torny_rls.active_id(), torny_rls.active_id()),
  '42501', null, 'a stroke cannot be written in the player''s name');
select ok(not torny_rls.try_insert_score(torny_rls.outsider_id(), 3), 'nor for themselves, when they are not on the card');

-- ── What stays closed ───────────────────────────────────────────────────────
select torny_rls.as_service();
update public.games set status = 'scheduled' where id = torny_rls.game_id();
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.try_insert_score(torny_rls.active_id(), 4), 'a round that has not started takes no stroke');
select is((select count(*)::int from public.scores where game_id = torny_rls.game_id()), 5,
  'but the organiser reads what is on the card');

select torny_rls.as_service();
update public.games set status = 'finished', ended_at = now() where id = torny_rls.game_id();
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.try_insert_score(torny_rls.active_id(), 4), 'a finished round takes no stroke');
select is((select count(*)::int from public.scores where game_id = torny_rls.game_id()), 5,
  'and the organiser still reads the card');

select torny_rls.as_service();
update public.games set status = 'active', ended_at = null, is_round_card = false where id = torny_rls.game_id();
select torny_rls.as_user(torny_rls.outsider_id());
select is((select count(*)::int from public.games where id = torny_rls.game_id()), 0,
  'a match in the cup is not a round card, and stays hidden');
select is((select count(*)::int from public.scores where game_id = torny_rls.game_id()), 0,
  'and so do its strokes');
select ok(not torny_rls.try_insert_score(torny_rls.active_id(), 4), 'and it takes no stroke');

select torny_rls.as_service();
update public.games set is_round_card = true where id = torny_rls.game_id();
update public.tournaments set created_by = torny_rls.flightmate_id() where id = torny_rls.cup_id();
select torny_rls.as_user(torny_rls.outsider_id());
select is((select count(*)::int from public.games where id = torny_rls.game_id()), 0,
  'someone who does not run the cup reads nothing');
select ok(not torny_rls.try_insert_score(torny_rls.active_id(), 4), 'and writes nothing');

-- ── A club cup: every club admin runs it ────────────────────────────────────
select torny_rls.as_service();
select torny_rls.seed_group_join();
insert into public.group_members (group_id, user_id, role)
  values (torny_rls.group_id(), torny_rls.outsider_id(), 'admin');
insert into public.tournaments (id, name, team_1_name, team_2_name, created_by, group_id)
  values ('00000000-0000-4000-a000-0000000000f3', 'RLS Club Cup', 'A', 'B',
          torny_rls.flightmate_id(), torny_rls.group_id());
update public.games set tournament_id = '00000000-0000-4000-a000-0000000000f3' where id = torny_rls.game_id();
select torny_rls.as_user(torny_rls.outsider_id());
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 5), 'a club admin keeps score in the club''s cup');
select torny_rls.as_service();
update public.group_members set role = 'member' where user_id = torny_rls.outsider_id();
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.try_insert_score(torny_rls.active_id(), 6), 'a member does not');

-- ── Guests in a cup with two organisers ─────────────────────────────────────
select torny_rls.as_service();
insert into auth.users (id, instance_id, aud, role, email)
  values (torny_rls.guest_id(), '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', 'cup-guest@example.test');
insert into public.users (id, email, name, is_guest, guest_created_by)
  values (torny_rls.guest_id(), 'cup-guest@example.test', 'Cup Guest', true, torny_rls.flightmate_id())
  on conflict (id) do update
    set name = excluded.name, is_guest = true, guest_created_by = excluded.guest_created_by;
update public.group_members set role = 'admin' where user_id = torny_rls.outsider_id();
select ok(not public.guest_usable_by(torny_rls.outsider_id(), torny_rls.guest_id()),
  'a guest from another organiser is not usable');
insert into public.tournament_participants (tournament_id, user_id)
  values ('00000000-0000-4000-a000-0000000000f3', torny_rls.guest_id());
select ok(public.guest_usable_by(torny_rls.outsider_id(), torny_rls.guest_id()),
  'until the guest is signed up for a cup the caller runs');
update public.group_members set role = 'member' where user_id = torny_rls.outsider_id();
select ok(not public.guest_usable_by(torny_rls.outsider_id(), torny_rls.guest_id()),
  'being a member of the club is not enough');

-- ── Groups ──────────────────────────────────────────────────────────────────
insert into public.tournament_participants (tournament_id, user_id, team_number) values
  (torny_rls.cup_id(), torny_rls.active_id(), 1),
  (torny_rls.cup_id(), torny_rls.flightmate_id(), 2),
  (torny_rls.cup_id(), torny_rls.submitted_id(), 2),
  (torny_rls.cup_id(), torny_rls.withdrawn_id(), null);

create or replace function torny_rls.group_of(p_user uuid) returns smallint language sql as $$
  select group_number from public.tournament_participants
   where tournament_id = torny_rls.cup_id() and user_id = p_user;
$$;

select throws_ok(
  format($q$update public.tournament_participants set group_number = 1 where tournament_id = %L and user_id = %L$q$,
         torny_rls.cup_id(), torny_rls.withdrawn_id()),
  '23514', null, 'a player without a team has no group');
select throws_ok(
  format($q$update public.tournament_participants set group_number = 0 where tournament_id = %L and user_id = %L$q$,
         torny_rls.cup_id(), torny_rls.active_id()),
  '23514', null, 'the first group is number 1');

update public.tournament_participants set group_number = 3
 where tournament_id = torny_rls.cup_id() and user_id = torny_rls.submitted_id();
select is(public.save_cup_groups(torny_rls.cup_id(),
            array[torny_rls.active_id(), torny_rls.flightmate_id()], array[1, 2]::smallint[]), 2,
  'save_cup_groups says how many it placed');
select is(torny_rls.group_of(torny_rls.active_id()), 1::smallint, 'the first player is in group 1');
select is(torny_rls.group_of(torny_rls.flightmate_id()), 2::smallint, 'the second in group 2');
select is(torny_rls.group_of(torny_rls.submitted_id()), null, 'a player left out of the round has no group');
select throws_ok(
  format($q$select public.save_cup_groups(%L, array[%L]::uuid[], array[1, 2]::smallint[])$q$,
         torny_rls.cup_id(), torny_rls.active_id()),
  '22023', null, 'one number per player');

select torny_rls.as_user(torny_rls.outsider_id());
select throws_ok(
  format($q$select public.save_cup_groups(%L, array[%L]::uuid[], array[1]::smallint[])$q$,
         torny_rls.cup_id(), torny_rls.active_id()),
  '42501', null, 'a client cannot call it');
select throws_ok(
  format($q$select public.guest_usable_by(%L, %L)$q$, torny_rls.outsider_id(), torny_rls.guest_id()),
  '42501', null, 'nor ask who may use a guest');
select torny_rls.as_user(torny_rls.active_id());
update public.tournament_participants set group_number = 2
 where tournament_id = torny_rls.cup_id() and user_id = torny_rls.active_id();
select torny_rls.as_service();
select is(torny_rls.group_of(torny_rls.active_id()), 1::smallint, 'a player cannot move themselves to another group');

select * from finish();
rollback;
