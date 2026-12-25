-- supabase/tests/team_card_locked_when_one_delivers_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- A team's strokes are locked once one of the team has delivered (#3174, 0279).
--
-- Team 1: active_id and submitted_id (delivered). Team 2: flightmate_id and
-- admin_id. withdrawn_id is on team 1 too. The game is a round card where the
-- teams share a ball on holes 1 to 9.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(30);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

create or replace function torny_rls.cup_id() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000f0'::uuid $$;

insert into public.tournaments (id, name, team_1_name, team_2_name, created_by)
  values (torny_rls.cup_id(), 'RLS Test Cup', 'A', 'B', torny_rls.outsider_id());
update public.games
   set tournament_id = torny_rls.cup_id(), is_round_card = true,
       mode_config = '{"kind":"solo_strokeplay","team_size":1,"team_ball":[{"from":1,"to":9,"format":"greensome_matchplay"}]}'
 where id = torny_rls.game_id();
update public.game_players set team_number = 2
 where game_id = torny_rls.game_id() and user_id in (torny_rls.flightmate_id(), torny_rls.admin_id());
insert into public.scoring_links (game_id, link_key) values (torny_rls.game_id(), repeat('a', 27));

create or replace function torny_rls.set_mode(p_mode text) returns void language sql as $$
  update public.games
     set game_mode = p_mode, mode_config = jsonb_build_object('kind', p_mode)
   where id = torny_rls.game_id();
$$;
create or replace function torny_rls.link_outcome(p_player uuid, p_hole int) returns text language sql as $$
  select outcome from public.save_scoring_link_strokes(repeat('a', 27), jsonb_build_array(
    jsonb_build_object('player_id', p_player, 'hole', p_hole, 'strokes', 4, 'client_updated_at', now())));
$$;

select torny_rls.seed_score(torny_rls.active_id(), 1);
select torny_rls.seed_score(torny_rls.active_id(), 10);

-- ── The teammate has delivered ──────────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
select ok(not torny_rls.try_insert_score(torny_rls.active_id(), 2), 'a shared hole takes no new stroke');
select ok(not torny_rls.try_update_score(torny_rls.active_id(), 1), 'and no correction');
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 11), 'an own-ball hole takes a new stroke');
select ok(torny_rls.try_update_score(torny_rls.active_id(), 10), 'and a correction');
select lives_ok(
  format($q$select * from public.upsert_score_if_newer(%L, %L, 3, 5, %L, now())$q$,
         torny_rls.game_id(), torny_rls.active_id(), torny_rls.active_id()),
  'the app''s first stroke on a shared hole is answered, not raised');
select is(
  (select was_applied from public.upsert_score_if_newer(
     torny_rls.game_id(), torny_rls.active_id(), 3, 5, torny_rls.active_id(), now())),
  null, 'with the same answer as on a delivered card');
select is(
  (select was_applied from public.upsert_score_if_newer(
     torny_rls.game_id(), torny_rls.active_id(), 1, 5, torny_rls.active_id(), now() + interval '1 second')),
  null, 'and so is a correction');
select is(
  (select count(*)::int from public.scores
    where game_id = torny_rls.game_id() and user_id = torny_rls.active_id() and hole_number in (2, 3)),
  0, 'nothing was written');

select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.try_insert_score(torny_rls.active_id(), 4), 'the organiser is refused on a shared hole');
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 12), 'and writes on an own-ball hole');

select torny_rls.as_user(torny_rls.flightmate_id());
select ok(torny_rls.try_insert_score(torny_rls.flightmate_id(), 2), 'the other team keeps its shared hole open');

select torny_rls.as_user(torny_rls.admin_id());
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 5), 'a global admin passes, as on a delivered card');

-- ── The scoring link ────────────────────────────────────────────────────────
select torny_rls.as_service();
select is(torny_rls.link_outcome(torny_rls.active_id(), 6), 'locked', 'the link answers locked on a shared hole');
select is(torny_rls.link_outcome(torny_rls.active_id(), 13), 'saved', 'and saves an own-ball hole');
select is(torny_rls.link_outcome(torny_rls.flightmate_id(), 6), 'saved', 'and the other team''s shared hole');
select is(torny_rls.link_outcome(torny_rls.outsider_id(), 6), 'not_in_group', 'a player who is not on the card is still that');

-- ── The other formats ───────────────────────────────────────────────────────
select torny_rls.set_mode('patsome');
select torny_rls.as_user(torny_rls.active_id());
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 6), 'patsome: hole 6 is own ball');
select ok(not torny_rls.try_insert_score(torny_rls.active_id(), 7), 'patsome: hole 7 is shared');
select torny_rls.as_service();
select torny_rls.set_mode('texas_scramble');
select torny_rls.as_user(torny_rls.active_id());
select ok(not torny_rls.try_insert_score(torny_rls.active_id(), 14), 'texas scramble shares every hole');
select torny_rls.as_service();
select torny_rls.set_mode('best_ball');
select torny_rls.as_user(torny_rls.active_id());
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 14), 'best ball shares none');

-- ── When it opens again ─────────────────────────────────────────────────────
select torny_rls.as_service();
select torny_rls.set_mode('greensome_matchplay');
update public.game_players set withdrawn_at = now()
 where game_id = torny_rls.game_id() and user_id = torny_rls.submitted_id();
select torny_rls.as_user(torny_rls.active_id());
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 15), 'a withdrawn teammate locks nothing');

select torny_rls.as_service();
update public.game_players set withdrawn_at = null, submitted_at = null
 where game_id = torny_rls.game_id() and user_id = torny_rls.submitted_id();
select torny_rls.as_user(torny_rls.active_id());
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 16), 'a reopened card opens the team''s holes');

-- ── A finished round is decided by 0148, not here ───────────────────────────
select torny_rls.as_service();
update public.game_players set submitted_at = now()
 where game_id = torny_rls.game_id() and user_id in (torny_rls.submitted_id(), torny_rls.active_id());
update public.games set status = 'finished', ended_at = now() where id = torny_rls.game_id();
select ok(not public.team_has_delivered(torny_rls.game_id(), torny_rls.active_id(), 1),
  'a finished round is not locked by this rule');

-- ── A stretch nobody can read counts as own ball ────────────────────────────
select ok(not public.team_shares_ball_on_hole('solo_strokeplay', '{}', 1), 'no team_ball');
select ok(not public.team_shares_ball_on_hole('solo_strokeplay', '{"team_ball":"x"}', 1), 'team_ball is not a list');
select ok(not public.team_shares_ball_on_hole('solo_strokeplay',
  '{"team_ball":[1,{"from":"a","to":9,"format":"greensome_matchplay"}]}', 1), 'a stretch without numbers');
select ok(not public.team_shares_ball_on_hole('solo_strokeplay',
  '{"team_ball":[{"from":1,"to":9,"format":"best_ball"}]}', 1), 'a format that shares no ball');
select ok(
  public.team_shares_ball_on_hole('solo_strokeplay', '{"team_ball":[{"from":1,"to":9,"format":"foursomes_matchplay"}]}', 9)
  and not public.team_shares_ball_on_hole('solo_strokeplay', '{"team_ball":[{"from":1,"to":9,"format":"foursomes_matchplay"}]}', 10),
  'the last hole of a stretch is in it, the next is not');

-- ── Who may ask ─────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'public.team_has_delivered(uuid, uuid, integer)', 'execute')
      and not has_function_privilege('anon', 'public.team_shares_ball_on_hole(text, jsonb, integer)', 'execute')
      and not has_function_privilege('authenticated', 'public.team_shares_ball_on_hole(text, jsonb, integer)', 'execute'),
  'anon asks neither function, and a signed-in client only the one the policies call');
select ok(not has_function_privilege('authenticated', 'public.save_scoring_link_strokes(text, jsonb)', 'execute'),
  'the link function is still for the service role only');

select * from finish();
rollback;
