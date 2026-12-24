-- supabase/tests/scores_row_identity_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- A stroke keeps its game, its player and its hole (#3174, 0276).
--
-- The guard is guard_scores_self_update. The UPDATE policies on scores check the
-- row before the change (USING), and permissive WITH CHECKs are OR-ed, so none
-- of them can compare the row with what it was.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

create or replace function torny_rls.cup_id() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000f0'::uuid $$;
create or replace function torny_rls.other_game_id() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000fa'::uuid $$;

-- outsider_id runs the cup and plays in neither game. Both games are round cards.
insert into public.tournaments (id, name, team_1_name, team_2_name, created_by)
  values (torny_rls.cup_id(), 'RLS Test Cup', 'A', 'B', torny_rls.outsider_id());
update public.games set tournament_id = torny_rls.cup_id(), is_round_card = true
 where id = torny_rls.game_id();
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, started_at, tournament_id, is_round_card)
  values (torny_rls.other_game_id(), 'RLS Other Game', torny_rls.course_id(), torny_rls.tee_box_id(),
          'active', 'solo_strokeplay', torny_rls.admin_id(), now(), torny_rls.cup_id(), true);

select torny_rls.seed_score(torny_rls.active_id(), 1);
select torny_rls.seed_score(torny_rls.active_id(), 2);
select torny_rls.seed_score(torny_rls.flightmate_id(), 3);

-- Moves the stroke on (active or flightmate, hole). NULL keeps a column.
-- TRUE when a row was moved.
create or replace function torny_rls.try_move_score(
  p_player uuid, p_hole int, p_to_game uuid, p_to_player uuid, p_to_hole int
) returns boolean
  language plpgsql as $$
  declare
    v_actor uuid := nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub';
    v_rows int;
  begin
    update public.scores
       set game_id = coalesce(p_to_game, game_id),
           user_id = coalesce(p_to_player, user_id),
           hole_number = coalesce(p_to_hole, hole_number),
           entered_by = coalesce(v_actor, entered_by),
           client_updated_at = now()
     where game_id = torny_rls.game_id() and user_id = p_player and hole_number = p_hole;
    get diagnostics v_rows = row_count;
    return v_rows > 0;
  exception when insufficient_privilege then return false;
  end;
$$;

-- ── A player ────────────────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
select ok(not torny_rls.try_move_score(torny_rls.active_id(), 1, torny_rls.other_game_id(), null, null),
  'a player cannot move their stroke to another game');
select ok(not torny_rls.try_move_score(torny_rls.active_id(), 1, null, torny_rls.flightmate_id(), null),
  'nor to another player');
select ok(not torny_rls.try_move_score(torny_rls.active_id(), 1, null, torny_rls.submitted_id(), null),
  'nor to a player who has delivered');
select ok(not torny_rls.try_move_score(torny_rls.active_id(), 1, null, null, 9),
  'nor to another hole');
select ok(not torny_rls.try_move_score(torny_rls.flightmate_id(), 3, null, null, 9),
  'nor the stroke of someone they keep score for');

-- ── The organiser ───────────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.try_move_score(torny_rls.active_id(), 2, torny_rls.other_game_id(), null, null),
  'the organiser cannot move a stroke out of the round card');
select ok(not torny_rls.try_move_score(torny_rls.active_id(), 2, null, torny_rls.submitted_id(), null),
  'nor to a player who has delivered');
select ok(not torny_rls.try_move_score(torny_rls.active_id(), 2, null, null, 9),
  'nor to another hole');

-- ── A finished game: the putts policy opens the row, not the move ────────────
select torny_rls.as_service();
update public.games set status = 'finished', ended_at = now() where id = torny_rls.game_id();
select torny_rls.as_user(torny_rls.active_id());
select ok(not torny_rls.try_move_score(torny_rls.active_id(), 1, torny_rls.other_game_id(), null, null),
  'a stroke cannot leave a finished game');
select torny_rls.as_service();
update public.games set status = 'active', ended_at = null where id = torny_rls.game_id();

-- ── What still works ────────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
select ok(torny_rls.try_update_score(torny_rls.active_id(), 1), 'a player corrects their own stroke');
select is((select was_applied from public.upsert_score_if_newer(
            torny_rls.game_id(), torny_rls.flightmate_id(), 3, 5, torny_rls.active_id(), now() + interval '1 second')), true,
  'the app''s own way of writing works');
select lives_ok(
  format($q$insert into public.scores (game_id, user_id, hole_number, strokes, entered_by, client_updated_at)
            values (%1$L, %2$L, 1, 6, %2$L, now())
            on conflict (game_id, user_id, hole_number) do update
              set game_id = excluded.game_id, user_id = excluded.user_id, hole_number = excluded.hole_number,
                  strokes = excluded.strokes, client_updated_at = excluded.client_updated_at$q$,
         torny_rls.game_id(), torny_rls.active_id()),
  'an upsert that writes the same three values works');
select torny_rls.as_user(torny_rls.outsider_id());
select ok(torny_rls.try_update_score(torny_rls.active_id(), 2), 'the organiser corrects a stroke');

select torny_rls.as_user(torny_rls.admin_id());
select ok(torny_rls.try_move_score(torny_rls.active_id(), 1, null, null, 10), 'an admin is not stopped');
select torny_rls.as_service();
select ok(torny_rls.try_move_score(torny_rls.active_id(), 10, null, null, 1), 'nor is the service role');
select is((select count(*)::int from public.scores where game_id = torny_rls.other_game_id()), 0,
  'no stroke ended up in the other game');

select * from finish();
rollback;
