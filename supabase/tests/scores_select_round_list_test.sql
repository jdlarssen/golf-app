-- supabase/tests/scores_select_round_list_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Who reads a stroke, with the rounds looked up once per query (0285).
--
-- 0285 changed how the SELECT policy on scores asks, not what it answers. This
-- file holds the answer for every branch, status by status, and the two things
-- the price depends on: one policy, with the list ahead of the calls per row.
--
-- The rig's five players are in flight 1, one of them withdrawn. Two more and a
-- guest are in flight 2, so more than four are active and flight 1 is not
-- "a small round" to flight 2 (`same_flight_or_solo`). Everybody has one stroke
-- on hole 1. The round is made by the rig's admin; the organiser who does not
-- play is outsider_id, set as created_by further down.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(38);

\ir fixtures/rls_helpers.psql

-- u1, u2: flight 2 · u3: a guest in flight 2 · u4: a stranger
create or replace function torny_rls.rl_user(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-a000-f8500000' || lpad(n::text, 4, '0'))::uuid
$$;
create or replace function torny_rls.rl_round(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-a000-f8510000' || lpad(n::text, 4, '0'))::uuid
$$;

select torny_rls.as_service();
select torny_rls.seed_active_game();

insert into auth.users (id, instance_id, aud, role, email)
select torny_rls.rl_user(n), '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
       'rl-user-' || n || '@example.test'
  from generate_series(1, 4) n;
insert into public.users (id, email, name, is_admin)
select torny_rls.rl_user(n), 'rl-user-' || n || '@example.test', 'RL User ' || n, false
  from generate_series(1, 4) n
on conflict (id) do update set name = excluded.name, is_admin = false;
update public.users set is_guest = true, guest_created_by = torny_rls.admin_id() where id = torny_rls.rl_user(3);

insert into public.game_players (game_id, user_id, team_number, flight_number)
select torny_rls.game_id(), torny_rls.rl_user(n), 2, 2 from generate_series(1, 3) n;
insert into public.scores (game_id, user_id, hole_number, strokes, entered_by, client_updated_at)
select game_id, user_id, 1, 4, user_id, now() from public.game_players where game_id = torny_rls.game_id();

-- What the CURRENT role reads in the round. SECURITY INVOKER on purpose: a
-- definer probe would run as the owner and pass every policy.
create or replace function torny_rls.rl_reads(p_user uuid) returns int language sql stable as $$
  select count(*)::int from public.scores where game_id = torny_rls.game_id() and user_id = p_user
$$;
-- "own flight/other flight", for a reader in flight 1.
create or replace function torny_rls.rl_flights() returns text language sql stable as $$
  select count(*) filter (where user_id = any(torny_rls.all_user_ids())) || '/' ||
         count(*) filter (where user_id <> all(torny_rls.all_user_ids()))
    from public.scores where game_id = torny_rls.game_id()
$$;
-- Any status, from any status: the transitions have their own guard and tests.
create or replace function torny_rls.rl_set(p_status text, p_visibility text) returns void language plpgsql as $$
begin
  perform torny_rls.as_service();
  update public.games
     set status = p_status::public.game_status, score_visibility = p_visibility,
         ended_at = case when p_status = 'finished' then now() end
   where id = torny_rls.game_id();
end $$;
grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- ── The control ─────────────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
select ok(not public.same_flight_or_solo(torny_rls.game_id(), torny_rls.rl_user(1)),
  'control: the flights are apart, so what is read across them comes from the list');

-- ── Active: live and reveal ─────────────────────────────────────────────────
select is(torny_rls.rl_flights(), '5/3', 'active and live: a player reads both flights');
select torny_rls.as_user(torny_rls.withdrawn_id());
select is(torny_rls.rl_flights(), '5/3', 'and so does one who withdrew');
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.rl_reads(torny_rls.rl_user(3)), 1, 'the strokes of a guest in the other flight are read too');
select torny_rls.as_user(torny_rls.rl_user(4));
select is(torny_rls.rl_flights(), '0/0', 'a stranger reads nothing in a live round');

select torny_rls.rl_set('active', 'reveal');
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.rl_flights(), '5/3', 'active and reveal: a player reads both flights');
select torny_rls.as_user(torny_rls.rl_user(4));
select is(torny_rls.rl_flights(), '0/0', 'a stranger reads nothing in a reveal round');

-- ── Not started ─────────────────────────────────────────────────────────────
select torny_rls.rl_set('scheduled', 'live');
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.rl_flights(), '5/0', 'scheduled: the whole of the own flight, nothing of the other');

select torny_rls.rl_set('draft', 'live');
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.rl_reads(torny_rls.active_id()), 1, 'draft: a player reads their own strokes');
select is((select count(*)::int from public.scores
            where game_id = torny_rls.game_id() and user_id <> all(torny_rls.all_user_ids())), 0,
  'and nothing of the other flight');
select torny_rls.as_user(torny_rls.admin_id());
select is(torny_rls.rl_flights(), '5/3', 'an admin reads all of a draft');

-- ── Finished ────────────────────────────────────────────────────────────────
select torny_rls.rl_set('finished', 'live');
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.rl_flights(), '5/3', 'finished: a player reads both flights');
select torny_rls.as_user(torny_rls.withdrawn_id());
select is(torny_rls.rl_flights(), '5/3', 'and so does one who withdrew');
select torny_rls.as_user(torny_rls.rl_user(4));
select is(torny_rls.rl_flights(), '0/0', 'a stranger reads nothing in a finished round');

-- Back to scheduled: the list is looked up again by the next query.
select torny_rls.rl_set('scheduled', 'live');
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.rl_flights(), '5/0', 'set back to scheduled: the other flight is gone in the next query');

-- ── The one who made the round and does not play ────────────────────────────
select torny_rls.rl_set('active', 'live');
update public.games set created_by = torny_rls.outsider_id() where id = torny_rls.game_id();
select torny_rls.as_user(torny_rls.outsider_id());
select is((select count(*)::int from public.games where id = torny_rls.game_id()), 1,
  'control: the one who made the round reads the round');
select is(torny_rls.rl_flights(), '0/0', 'but none of its strokes while it is active');
select torny_rls.rl_set('finished', 'live');
select torny_rls.as_user(torny_rls.outsider_id());
select is(torny_rls.rl_flights(), '0/0', 'and none when it is finished');

-- ── Off the roster ──────────────────────────────────────────────────────────
select torny_rls.as_service();
delete from public.game_players where game_id = torny_rls.game_id() and user_id = torny_rls.active_id();
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.rl_reads(torny_rls.active_id()), 1, 'off the roster of a finished round: the own strokes are read');
select is(torny_rls.rl_flights(), '1/0', 'and nobody else''s');

-- ── The list itself ─────────────────────────────────────────────────────────
-- u1 is on one round of each kind, and there is an active round without them.
select torny_rls.as_service();
insert into public.games (id, name, course_id, tee_box_id, status, score_visibility, game_mode, created_by, started_at)
select torny_rls.rl_round(n), 'RL Round ' || n, torny_rls.course_id(), torny_rls.tee_box_id(),
       s::public.game_status, v, 'solo_strokeplay', torny_rls.admin_id(), now()
  from (values (1, 'draft', 'live'), (2, 'scheduled', 'live'), (3, 'active', 'live'),
               (4, 'active', 'reveal'), (5, 'finished', 'reveal'), (6, 'active', 'live')) r(n, s, v);
insert into public.game_players (game_id, user_id, team_number, flight_number)
select torny_rls.rl_round(n), torny_rls.rl_user(1), 1, 1 from generate_series(1, 5) n;
insert into public.game_players (game_id, user_id, team_number, flight_number)
values (torny_rls.rl_round(6), torny_rls.rl_user(2), 1, 1);

select torny_rls.as_user(torny_rls.rl_user(1));
select is(
  (select array_agg(id order by id) from public.round_ids_with_all_strokes() id),
  (select array_agg(id order by id) from unnest(array[
     torny_rls.game_id(), torny_rls.rl_round(3), torny_rls.rl_round(4), torny_rls.rl_round(5)]) id),
  'the list is the reader''s active and finished rounds, and no other');
select torny_rls.as_user(torny_rls.rl_user(4));
select is((select count(*)::int from public.round_ids_with_all_strokes()), 0, 'a stranger has an empty list');
select torny_rls.as_user(torny_rls.admin_id());
select is((select count(*)::int from public.round_ids_with_all_strokes() id where id = torny_rls.rl_round(3)), 0,
  'an admin has only the rounds they are on: the list is about the roster');

-- ── Without an account ──────────────────────────────────────────────────────
select torny_rls.as_service();
select set_config('role', 'anon', true);
select lives_ok('select count(*) from public.scores', 'anon asks for strokes without an error');
select is((select count(*)::int from public.scores), 0, 'and gets none');
select throws_ok('select public.round_ids_with_all_strokes()', '42501', null, 'anon cannot call the list');
select torny_rls.as_service();

select ok(not has_function_privilege('anon', 'public.round_ids_with_all_strokes()', 'execute'), 'anon has no grant');
select ok(has_function_privilege('authenticated', 'public.round_ids_with_all_strokes()', 'execute'), 'authenticated has one');
select ok(has_function_privilege('service_role', 'public.round_ids_with_all_strokes()', 'execute'), 'and so has service_role');

-- ── How the function is built ───────────────────────────────────────────────
select ok((select prosecdef from pg_proc where oid = 'public.round_ids_with_all_strokes()'::regprocedure),
  'the list is SECURITY DEFINER');
select is((select provolatile::text from pg_proc where oid = 'public.round_ids_with_all_strokes()'::regprocedure), 's',
  'and STABLE');
select ok((select 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.round_ids_with_all_strokes()'::regprocedure),
  'with an empty search_path');

-- ── One policy, the list first ──────────────────────────────────────────────
select is((select count(*)::int from pg_policies
            where schemaname = 'public' and tablename = 'scores' and cmd in ('SELECT', 'ALL')), 1,
  'scores has one policy for reading');
select is((select roles::text from pg_policies
            where schemaname = 'public' and tablename = 'scores' and cmd = 'SELECT'), '{authenticated}',
  'for authenticated only');

create or replace function torny_rls.rl_at(p_text text) returns int language sql stable as $$
  select strpos(qual, p_text) from pg_policies
   where schemaname = 'public' and tablename = 'scores' and cmd = 'SELECT'
$$;
select ok(torny_rls.rl_at('round_ids_with_all_strokes') > 0, 'the policy asks for the list');
select ok(torny_rls.rl_at('manages_round_card') > torny_rls.rl_at('round_ids_with_all_strokes'),
  'before it asks who manages the round card, row by row');
select ok(torny_rls.rl_at('same_flight_or_solo') > torny_rls.rl_at('round_ids_with_all_strokes'),
  'and before it asks about the flight, row by row');
select ok(torny_rls.rl_at('is_participant_of_finished_tournament') > torny_rls.rl_at('round_ids_with_all_strokes'),
  'and before it asks about the finished cup');

select * from finish();
rollback;
