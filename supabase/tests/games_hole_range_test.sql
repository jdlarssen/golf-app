-- supabase/tests/games_hole_range_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Cup rounds built from matches (#3174, migration 0274): games.hole_from /
-- hole_to, is_round_card, cup_win_points / cup_tie_points.
--
-- The organiser owns the match, so RLS lets every PATCH below through. Only the
-- CHECKs can stop it (hostile PATCH, #440).
--
--   1–2.   holes 7–9 on a singles match                           → ok, stored
--   3–6.   first hole after the last, hole 0, hole 19, a segment
--          name that says something else than the holes            → 23514
--   7.     fewer than 18 holes on a stroke play round             → 23514
--   8–9.   1.5 for a win and 0 for a tie                          → ok, stored
--   10–14. two decimals, 0 for a win, below 0, NaN, Infinity      → 23514
--   15–17. a round card outside a cup, on nine holes, or with a
--          source game                                            → 23514
--   18–20. an outsider's PATCH                                    → 0 rows
--   21–22. an insert that only knows hole_segment = 'back9'       → 10–18
--   23–25. deleting the cup keeps the round, without the flag
--
-- Every probe and its check are separate statements (#1910).
-- Depends on 0274. Run via: supabase test db (see supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

\ir fixtures/rls_helpers.psql

-- ── Scenario-local fixtures (hr_ = hole range) ────────────────────────────────
create or replace function torny_rls.hr_cup()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000001'::uuid $$;
create or replace function torny_rls.hr_card()  returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000002'::uuid $$;
create or replace function torny_rls.hr_match() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000003'::uuid $$;
create or replace function torny_rls.hr_solo()  returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000004'::uuid $$;
create or replace function torny_rls.hr_old()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-317400000005'::uuid $$;

-- security definer: reads past RLS.
create or replace function torny_rls.hr_holes_of(p_game uuid) returns text
  language sql security definer set search_path = '' as $$
    select hole_from || '-' || hole_to || ' ' || hole_segment from public.games where id = p_game;
$$;
create or replace function torny_rls.hr_points_of(p_game uuid) returns numeric[]
  language sql security definer set search_path = '' as $$
    select array[cup_win_points, cup_tie_points] from public.games where id = p_game;
$$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- ── Seed ──────────────────────────────────────────────────────────────────────
-- active_id organises a cup with one round card and one singles match that
-- reads it, and a stroke play round outside the cup.
select torny_rls.as_service();
select torny_rls.seed_active_game();

insert into public.tournaments (id, name, team_1_name, team_2_name, status, created_by) values
  (torny_rls.hr_cup(), 'HR Cup', 'Europa', 'USA', 'active', torny_rls.active_id());

insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, tournament_id, is_round_card) values
  (torny_rls.hr_card(), 'HR card', torny_rls.course_id(), torny_rls.tee_box_id(), 'draft', 'solo_strokeplay', torny_rls.active_id(), torny_rls.hr_cup(), true);
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, tournament_id, source_game_id) values
  (torny_rls.hr_match(), 'HR match', torny_rls.course_id(), torny_rls.tee_box_id(), 'draft', 'singles_matchplay', torny_rls.active_id(), torny_rls.hr_cup(), torny_rls.hr_card());
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by) values
  (torny_rls.hr_solo(), 'HR solo', torny_rls.course_id(), torny_rls.tee_box_id(), 'draft', 'solo_strokeplay', torny_rls.active_id());

-- ═════════════════════════════════════════════════════════════════════════════
-- The holes
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.active_id());

select lives_ok(
  $$ update public.games set hole_from = 7, hole_to = 9, hole_segment = 'range' where id = torny_rls.hr_match() $$,
  'the organiser CAN let a match count holes 7 to 9'
);
select is(torny_rls.hr_holes_of(torny_rls.hr_match()), '7-9 range', 'holes 7 to 9 are stored');

select throws_ok(
  $$ update public.games set hole_from = 9, hole_to = 7 where id = torny_rls.hr_match() $$,
  '23514', null, 'the first hole cannot come after the last'
);
select throws_ok(
  $$ update public.games set hole_from = 0 where id = torny_rls.hr_match() $$,
  '23514', null, 'there is no hole 0'
);
select throws_ok(
  $$ update public.games set hole_to = 19 where id = torny_rls.hr_match() $$,
  '23514', null, 'there is no hole 19'
);
select throws_ok(
  $$ update public.games set hole_segment = 'front9' where id = torny_rls.hr_match() $$,
  '23514', null, 'the segment name must say the same as the holes'
);
select throws_ok(
  $$ update public.games set hole_to = 6, hole_segment = 'range' where id = torny_rls.hr_solo() $$,
  '23514', null, 'a stroke play round counts 18 holes'
);

-- ═════════════════════════════════════════════════════════════════════════════
-- The points
-- ═════════════════════════════════════════════════════════════════════════════
select lives_ok(
  $$ update public.games set cup_win_points = 1.5, cup_tie_points = 0 where id = torny_rls.hr_match() $$,
  'one decimal for a win and 0 for a tie are fine'
);
select is(torny_rls.hr_points_of(torny_rls.hr_match()), array[1.5, 0]::numeric[], 'the points are stored');

select throws_ok(
  $$ update public.games set cup_win_points = 1.25 where id = torny_rls.hr_match() $$,
  '23514', null, 'two decimals for a win are refused'
);
select throws_ok(
  $$ update public.games set cup_win_points = 0 where id = torny_rls.hr_match() $$,
  '23514', null, 'a win is worth more than 0'
);
select throws_ok(
  $$ update public.games set cup_tie_points = -0.5 where id = torny_rls.hr_match() $$,
  '23514', null, 'a tie is never worth less than 0'
);
select throws_ok(
  $$ update public.games set cup_win_points = 'NaN' where id = torny_rls.hr_match() $$,
  '23514', null, 'NaN is refused'
);
select throws_ok(
  $$ update public.games set cup_tie_points = 'Infinity' where id = torny_rls.hr_match() $$,
  '23514', null, 'Infinity is refused'
);

-- ═════════════════════════════════════════════════════════════════════════════
-- The round card
-- ═════════════════════════════════════════════════════════════════════════════
select throws_ok(
  $$ update public.games set is_round_card = true where id = torny_rls.hr_solo() $$,
  '23514', null, 'a round outside a cup cannot be a round card'
);
select throws_ok(
  $$ update public.games set game_mode = 'singles_matchplay', hole_to = 9, hole_segment = 'front9'
     where id = torny_rls.hr_card() $$,
  '23514', null, 'a round card holds all 18 holes'
);
select throws_ok(
  $$ update public.games set is_round_card = true, hole_from = 1, hole_to = 18, hole_segment = 'full'
     where id = torny_rls.hr_match() $$,
  '23514', null, 'a match that reads another scorecard cannot be a round card'
);

-- ═════════════════════════════════════════════════════════════════════════════
-- An outsider
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.outsider_id());

select lives_ok(
  $$ update public.games set hole_from = 1, hole_to = 6, cup_win_points = 9 where id = torny_rls.hr_match() $$,
  'an outsider''s PATCH runs without error (RLS matches 0 rows)'
);
select is(torny_rls.hr_holes_of(torny_rls.hr_match()), '7-9 range', '…and the holes are unchanged');
select is(torny_rls.hr_points_of(torny_rls.hr_match()), array[1.5, 0]::numeric[], '…and so are the points');

-- ═════════════════════════════════════════════════════════════════════════════
-- Trigger games_keep_hole_range_shape
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.active_id());

select lives_ok(
  $$ insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, hole_segment)
     values (torny_rls.hr_old(), 'HR old', torny_rls.course_id(), torny_rls.tee_box_id(), 'draft',
             'singles_matchplay', torny_rls.active_id(), 'back9') $$,
  'an insert that only knows the segment name goes through'
);
select is(torny_rls.hr_holes_of(torny_rls.hr_old()), '10-18 back9', '…and gets holes 10 to 18');

select torny_rls.as_service();

select lives_ok(
  $$ delete from public.tournaments where id = torny_rls.hr_cup() $$,
  'a cup with a round card can be deleted'
);
select is(
  (select tournament_id from public.games where id = torny_rls.hr_card()), null::uuid,
  '…the round is kept, without its cup'
);
select is(
  (select is_round_card from public.games where id = torny_rls.hr_card()), false,
  '…and is an ordinary round'
);

select * from finish();
rollback;
