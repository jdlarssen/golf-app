-- supabase/tests/scoring_links_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- The scoring link (#3174, 0275): who can read the key, what a link may write,
-- and every refusal of save_scoring_link_strokes.
--
-- The fixture game stands in for a round card. active_id and flightmate_id have
-- open cards, submitted_id has delivered, withdrawn_id has withdrawn and
-- outsider_id is not on the card.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(46);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

insert into public.tournaments (id, name, team_1_name, team_2_name, created_by)
  values ('00000000-0000-4000-a000-0000000000f0', 'RLS Test Cup', 'A', 'B', torny_rls.admin_id());
update public.games
   set tournament_id = '00000000-0000-4000-a000-0000000000f0', is_round_card = true
 where id = torny_rls.game_id();

create or replace function torny_rls.key_a() returns text language sql immutable as $$ select repeat('a', 27) $$;
create or replace function torny_rls.key_b() returns text language sql immutable as $$ select repeat('b', 27) $$;
create or replace function torny_rls.key_c() returns text language sql immutable as $$ select repeat('c', 27) $$;

create or replace function torny_rls.make_link(p_key text, p_replace boolean)
  returns table(outcome text, active_key text, active_since timestamptz, is_new boolean)
  language sql as $$
    select * from public.create_scoring_link(
      '00000000-0000-4000-a000-0000000000f0', torny_rls.game_id(), p_key, p_replace);
  $$;

-- One stroke through a link; the outcome.
create or replace function torny_rls.save(
  p_key text, p_player uuid, p_hole int, p_strokes int, p_at timestamptz default now()
) returns text language sql as $$
  select r.outcome from public.save_scoring_link_strokes(p_key, jsonb_build_array(jsonb_build_object(
    'player_id', p_player, 'hole', p_hole, 'strokes', p_strokes, 'client_updated_at', p_at))) r;
$$;

create or replace function torny_rls.strokes_of(p_player uuid, p_hole int) returns int language sql as $$
  select strokes from public.scores
   where game_id = torny_rls.game_id() and user_id = p_player and hole_number = p_hole;
$$;

create or replace function torny_rls.link_of(p_player uuid, p_hole int) returns uuid language sql as $$
  select scoring_link_id from public.scores
   where game_id = torny_rls.game_id() and user_id = p_player and hole_number = p_hole;
$$;

-- ── Making a link ───────────────────────────────────────────────────────────
select results_eq(
  $$ select outcome, active_key, is_new from torny_rls.make_link(torny_rls.key_a(), false) $$,
  $$ values ('ok', repeat('a', 27), true) $$,
  'the first link is made');
select results_eq(
  $$ select outcome, active_key, is_new from torny_rls.make_link(torny_rls.key_b(), false) $$,
  $$ values ('ok', repeat('a', 27), false) $$,
  'asking again gives the link that works, and shared links stay alive');
select is(
  (select outcome from public.create_scoring_link(
    '00000000-0000-4000-a000-0000000000f1', torny_rls.game_id(), torny_rls.key_b(), true)),
  'not_found', 'a card in another cup gives not_found');
update public.games set is_round_card = false where id = torny_rls.game_id();
select is((select outcome from torny_rls.make_link(torny_rls.key_b(), true)),
  'not_round_card', 'a match gets no link');
update public.games set is_round_card = true, status = 'finished' where id = torny_rls.game_id();
select is((select outcome from torny_rls.make_link(torny_rls.key_b(), true)),
  'finished', 'a finished round gets no link');
update public.games set status = 'active' where id = torny_rls.game_id();

-- ── Saving ──────────────────────────────────────────────────────────────────
select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 1, 5), 'saved', 'an open card takes the stroke');
select is(torny_rls.strokes_of(torny_rls.active_id(), 1), 5, 'the stroke is stored');
select results_eq(
  $$ select entered_by, scoring_link_id is not null from public.scores
      where game_id = torny_rls.game_id() and user_id = torny_rls.active_id() and hole_number = 1 $$,
  $$ values (torny_rls.active_id(), true) $$,
  'entered_by is the player, and the link is marked');

select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 1, 7, now() - interval '1 minute'),
  'newer_exists', 'an older stroke does not win');
select is(torny_rls.strokes_of(torny_rls.active_id(), 1), 5, 'and changes nothing');
select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 1, 6, now() + interval '1 second'),
  'saved', 'a newer stroke wins');
select is(torny_rls.strokes_of(torny_rls.active_id(), 1), 6, 'and is stored');
select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 2, 4, now() + interval '1 day'),
  'saved', 'a phone with a fast clock gets its stroke saved');
select ok(
  (select client_updated_at <= now() from public.scores
    where game_id = torny_rls.game_id() and user_id = torny_rls.active_id() and hole_number = 2),
  'with the server clock, so it does not win for a day');

-- ── Every refusal ───────────────────────────────────────────────────────────
select is(torny_rls.save(torny_rls.key_c(), torny_rls.active_id(), 3, 4), 'link_off', 'a wrong key is refused');
select is(torny_rls.save(torny_rls.key_a(), torny_rls.outsider_id(), 3, 4), 'not_in_group', 'a player from another group is refused');
select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 0, 4), 'bad_hole', 'hole 0 is refused');
select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 19, 4), 'bad_hole', 'hole 19 is refused');
select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 3, 0), 'bad_strokes', '0 strokes is refused');
select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 3, 21), 'bad_strokes', '21 strokes is refused');
select is(torny_rls.save(torny_rls.key_a(), torny_rls.submitted_id(), 3, 4), 'locked', 'a delivered card is refused');
select is(torny_rls.save(torny_rls.key_a(), torny_rls.withdrawn_id(), 3, 4), 'locked', 'a withdrawn player is refused');

update public.games set status = 'scheduled' where id = torny_rls.game_id();
select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 3, 4), 'not_started', 'a round that has not started is refused');
update public.games set status = 'finished' where id = torny_rls.game_id();
select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 3, 4), 'finished', 'a finished round is refused');
update public.games set status = 'active' where id = torny_rls.game_id();

select is(
  (select count(*)::int from public.scores where game_id = torny_rls.game_id() and hole_number not in (1, 2)),
  0, 'no refused stroke was written');

select results_eq(
  format($$ select hole, outcome from public.save_scoring_link_strokes(%L, %L::jsonb) $$,
    torny_rls.key_a(),
    jsonb_build_array(
      jsonb_build_object('player_id', torny_rls.submitted_id(), 'hole', 4, 'strokes', 4, 'client_updated_at', now()),
      jsonb_build_object('player_id', torny_rls.flightmate_id(), 'hole', 5, 'strokes', 4, 'client_updated_at', now()))),
  $$ values (4, 'locked'), (5, 'saved') $$,
  'one refused stroke does not stop the others, and the answers keep the order');

-- ── A new link stops the old one ────────────────────────────────────────────
select results_eq(
  $$ select outcome, active_key, is_new from torny_rls.make_link(torny_rls.key_b(), true) $$,
  $$ values ('ok', repeat('b', 27), true) $$,
  'a new link is made');
select is(torny_rls.save(torny_rls.key_a(), torny_rls.active_id(), 6, 4), 'link_off', 'the old key stops at once');
select is(torny_rls.save(torny_rls.key_b(), torny_rls.active_id(), 6, 4), 'saved', 'the new key works');
select is((select game_id from public.find_scoring_link(torny_rls.key_b())), torny_rls.game_id(),
  'the new key finds the round');
select is((select count(*)::int from public.find_scoring_link(torny_rls.key_a())), 0,
  'the old key finds nothing');
select ok(torny_rls.link_of(torny_rls.active_id(), 1) is not null, 'strokes from the old link stay marked');

-- ── The marker belongs to the server ────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
update public.scores set scoring_link_id = null, client_updated_at = now() + interval '1 second'
 where game_id = torny_rls.game_id() and user_id = torny_rls.active_id() and hole_number = 6;
select torny_rls.as_service();
select ok(torny_rls.link_of(torny_rls.active_id(), 6) is not null,
  'a signed-in player cannot remove the marker without changing the number');

select torny_rls.as_user(torny_rls.active_id());
update public.scores set strokes = 8, client_updated_at = now() + interval '2 seconds'
 where game_id = torny_rls.game_id() and user_id = torny_rls.active_id() and hole_number = 6;
insert into public.scores (game_id, user_id, hole_number, strokes, entered_by, client_updated_at, scoring_link_id)
  select torny_rls.game_id(), torny_rls.active_id(), 7, 4, torny_rls.active_id(), now(), s.scoring_link_id
    from public.scores s
   where s.game_id = torny_rls.game_id() and s.user_id = torny_rls.active_id() and s.hole_number = 1;
select torny_rls.as_service();
select ok(torny_rls.strokes_of(torny_rls.active_id(), 6) = 8 and torny_rls.link_of(torny_rls.active_id(), 6) is null,
  'a number corrected by someone signed in loses the marker');
select ok(torny_rls.strokes_of(torny_rls.active_id(), 7) = 4 and torny_rls.link_of(torny_rls.active_id(), 7) is null,
  'a signed-in player cannot claim a stroke came through a link');

-- ── Nobody but the service role reaches the key ─────────────────────────────
select ok(not has_table_privilege('anon', 'public.scoring_links', 'select, insert, update, delete'),
  'anon has no access to scoring_links');
select ok(not has_table_privilege('authenticated', 'public.scoring_links', 'select, insert, update, delete'),
  'authenticated has no access to scoring_links');
select ok(
  not has_function_privilege('anon', 'public.save_scoring_link_strokes(text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.save_scoring_link_strokes(text, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.create_scoring_link(uuid, uuid, text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.create_scoring_link(uuid, uuid, text, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.find_scoring_link(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.find_scoring_link(text)', 'execute'),
  'only the service role calls the three functions');
select ok(
  has_function_privilege('service_role', 'public.save_scoring_link_strokes(text, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.create_scoring_link(uuid, uuid, text, boolean)', 'execute'),
  'and the service role can');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$ insert into public.scores (game_id, user_id, hole_number, strokes, entered_by, client_updated_at)
     values ('00000000-0000-4000-a000-0000000000a0', '00000000-0000-4000-a000-0000000000d1', 9, 3,
             '00000000-0000-4000-a000-0000000000d1', now()) $$,
  '42501', null, 'anon cannot insert a stroke');
select throws_ok(
  $$ select link_key from public.scoring_links $$, '42501', null, 'anon cannot read a key');
reset role;
select torny_rls.as_service();

-- ── The link stops with the cup ─────────────────────────────────────────────
-- Deleting a cup keeps a round that has strokes, as an ordinary round that is
-- still active, and clears is_round_card (0274). Nobody can list or turn off
-- its link after that, so the link must stop by itself.
delete from public.tournaments where id = '00000000-0000-4000-a000-0000000000f0';
select results_eq(
  $$ select status::text, is_round_card from public.games where id = torny_rls.game_id() $$,
  $$ values ('active', false) $$,
  'the round outlives its cup, still active and no longer a round card');
select is((select count(*)::int from public.find_scoring_link(torny_rls.key_b())), 0,
  'the key finds nothing when the cup is gone');
select is(torny_rls.save(torny_rls.key_b(), torny_rls.active_id(), 8, 4), 'link_off',
  'and saves nothing');
select is(torny_rls.strokes_of(torny_rls.active_id(), 8), null, 'no stroke was written');

-- ── The link goes with the round ────────────────────────────────────────────
delete from public.games where id = torny_rls.game_id();
select is((select count(*)::int from public.scoring_links where game_id = torny_rls.game_id()), 0, 'deleting the round deletes its links');

select * from finish();
rollback;
