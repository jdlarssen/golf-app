-- supabase/tests/scores_finished_game_select_rls_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- RLS integration test: the finished-game branch of `scores select gating per
-- mode`, for a plain game (tournament_id NULL). #3113 reads every player's card
-- after the round with the player's own session, so this branch is the gate.
--
-- Invariant under test: once a plain game is FINISHED, a participant may read
-- the scores of every player in it — also a player in another flight — while
-- nobody outside the game may:
--
--   (a) participant in flight 1 reads a flight-2 player's scores        → >0 rows
--       (and the same-flight helper is FALSE for the pair, so the rows
--        come from the finished branch, not from `same_flight_or_solo`)
--   (b) a signed-in stranger (not in the game) reads the same scores    → 0 rows
--   (c) the organiser who did not play (`created_by`, not in
--       game_players, not an admin) reads them                          → 0 rows
--       (`Leaderboard.tsx` relies on this: an organiser gets the game,
--        not the scores)
--
-- The game has six active players in two flights, so the single-flight
-- shortcut in `same_flight_or_solo` (≤4 active players) does not apply.
--
-- Runs as the `authenticated` role with a forged JWT `sub` claim, the same
-- runtime path the app uses. The seeding role (postgres) BYPASSES RLS, hence
-- the explicit SET ROLE before every probe.
--
-- Run via:  supabase test db   (boots local stack → applies migrations → here)
-- See supabase/tests/README.md.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

\ir fixtures/rls_helpers.psql

-- ─────────────────────────────────────────────────────────────────────────────
-- Scenario-local fixtures (fg_ = finished game). Distinct ids from the main rig
-- and from the finished-tournament test, so no reset collides with these rows.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function torny_rls.fg_game() returns uuid language sql immutable as $$
  select '00000000-0000-4000-a000-f81000000001'::uuid
$$;

-- u1–u3: flight 1 · u4–u6: flight 2 · u7: stranger · u8: organiser who did not play.
create or replace function torny_rls.fg_user(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-a000-f8200000' || lpad(n::text, 4, '0'))::uuid
$$;

-- Tear down this scenario's rows, FK-ordered.
create or replace function torny_rls.fg_reset() returns void language plpgsql as $$
declare i int;
begin
  delete from public.scores       where game_id = torny_rls.fg_game();
  delete from public.game_players where game_id = torny_rls.fg_game();
  delete from public.games        where id      = torny_rls.fg_game();
  for i in 1..8 loop
    delete from public.users where id = torny_rls.fg_user(i);
    delete from auth.users  where id = torny_rls.fg_user(i);
  end loop;
end;
$$;

-- Full seed. Service role only.
create or replace function torny_rls.fg_seed() returns void language plpgsql as $$
declare i int;
begin
  perform torny_rls.fg_reset();

  for i in 1..8 loop
    insert into auth.users (id, instance_id, aud, role, email)
      values (torny_rls.fg_user(i), '00000000-0000-0000-0000-000000000000'::uuid,
              'authenticated', 'authenticated', 'fg-user-' || i || '@example.test')
    on conflict (id) do nothing;
    -- Nobody here is an admin: `is_admin()` would open every score.
    insert into public.users (id, email, name, is_admin)
      values (torny_rls.fg_user(i), 'fg-user-' || i || '@example.test', 'FG User ' || i, false)
    on conflict (id) do update
      set email = excluded.email, name = excluded.name, is_admin = excluded.is_admin;
  end loop;

  -- Course + tee come from the main rig (seed_active_game ran first); re-insert
  -- defensively so this seed also stands alone.
  insert into public.courses (id, name, created_by)
    values (torny_rls.course_id(), 'RLS Test Course', torny_rls.admin_id())
  on conflict (id) do nothing;
  insert into public.course_holes (course_id, hole_number, stroke_index, par_mens, par_ladies, par_juniors)
    select torny_rls.course_id(), h, h, 4, 4, 4 from generate_series(1, 18) as h
  on conflict do nothing;
  insert into public.tee_boxes (id, course_id, name, slope_mens, course_rating_mens, par_total_mens)
    values (torny_rls.tee_box_id(), torny_rls.course_id(), 'White', 113, 70.0, 72)
  on conflict (id) do nothing;

  -- A plain FINISHED game (tournament_id NULL), owned by u8 who is not in it.
  -- game_mode must satisfy the 0111 games_game_mode_check; solo_strokeplay is
  -- the fixture-proven slug and the SELECT policy never reads the mode.
  insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, started_at, tournament_id)
    values (torny_rls.fg_game(), 'FG Finished Game', torny_rls.course_id(), torny_rls.tee_box_id(),
            'finished', 'solo_strokeplay', torny_rls.fg_user(8), now(), null);

  for i in 1..6 loop
    insert into public.game_players (game_id, user_id, team_number, flight_number)
      values (torny_rls.fg_game(), torny_rls.fg_user(i), 1 + (i - 1) % 2, case when i <= 3 then 1 else 2 end);
  end loop;

  -- Two holes for u4 (flight 2) and one for u1 (flight 1): an exact count to assert.
  insert into public.scores (game_id, user_id, hole_number, strokes, entered_by, client_updated_at) values
    (torny_rls.fg_game(), torny_rls.fg_user(4), 1, 5, torny_rls.fg_user(4), now()),
    (torny_rls.fg_game(), torny_rls.fg_user(4), 2, 4, torny_rls.fg_user(4), now()),
    (torny_rls.fg_game(), torny_rls.fg_user(1), 1, 4, torny_rls.fg_user(1), now());
end;
$$;

-- How many of one player's score rows the CURRENT role/JWT can see. SECURITY
-- INVOKER on purpose — a definer probe would run as the owner and bypass RLS,
-- which is the one thing this file exists to measure.
create or replace function torny_rls.fg_visible_scores(p_user uuid) returns int
  language sql stable as $$
  select count(*)::int from public.scores where game_id = torny_rls.fg_game() and user_id = p_user;
$$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

select torny_rls.as_service();
select torny_rls.seed_active_game();  -- course + tee + admin
select torny_rls.fg_seed();

-- ═════════════════════════════════════════════════════════════════════════════
-- (a) Participant in flight 1 reads a flight-2 player's card
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.fg_user(1));

select ok(
  not public.same_flight_or_solo(torny_rls.fg_game(), torny_rls.fg_user(4)),
  '#3113 control: u1 and u4 are not in the same flight, and the game has more than four players'
);
select cmp_ok(
  torny_rls.fg_visible_scores(torny_rls.fg_user(4)), '>', 0,
  '#3113: a participant reads the scores of a player in another flight once the game is finished'
);
select is(
  torny_rls.fg_visible_scores(torny_rls.fg_user(4)), 2,
  '#3113: she reads ALL of that player''s rows, the whole card'
);

-- ═════════════════════════════════════════════════════════════════════════════
-- (b) A signed-in stranger, in no game
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.fg_user(7));

select is(
  torny_rls.fg_visible_scores(torny_rls.fg_user(4)), 0,
  '#3113: a stranger reads 0 rows in the finished game'
);
select is(
  torny_rls.fg_visible_scores(torny_rls.fg_user(1)), 0,
  '#3113: a stranger reads 0 rows of any player in it'
);

-- ═════════════════════════════════════════════════════════════════════════════
-- (c) The organiser who did not play
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.fg_user(8));

select ok(
  not public.is_admin(),
  '#3113 control: the organiser is not an admin'
);
select is(
  torny_rls.fg_visible_scores(torny_rls.fg_user(4)), 0,
  '#3113: the organiser who is not in game_players reads 0 rows (Leaderboard.tsx relies on it)'
);

-- Sanity: the seeding role really does bypass RLS, so the asserts above are the
-- meaningful ones.
select torny_rls.as_service();
select cmp_ok(
  torny_rls.fg_visible_scores(torny_rls.fg_user(4)), '>', 0,
  'service role bypasses RLS (sanity — confirms the authenticated asserts are real)'
);

select torny_rls.fg_reset();

select * from finish();
rollback;
