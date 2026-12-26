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

select plan(68);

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
  false, 'as a stroke that lost to a newer one');
-- The clients drop a stroke from their queue only when the stamp in the answer is
-- newer than their own (interpretUpsertReply in lib/sync/upsertReply.ts).
select results_eq(
  format($q$select strokes, putts, client_updated_at > '2026-05-01 10:00:00.123+00', was_applied
              from public.upsert_score_if_newer(%L, %L, 3, 5, %L, '2026-05-01 10:00:00.123+00')$q$,
         torny_rls.game_id(), torny_rls.active_id(), torny_rls.active_id()),
  $q$values (null::int, null::int, true, false)$q$,
  'a first stroke: the server has none, and the stamp is newer than the phone''s');
select results_eq(
  format($q$select a.strokes, a.client_updated_at > now() + interval '1 second', a.was_applied
              from public.upsert_score_if_newer(%L, %L, 1, 5, %L, now() + interval '1 second') a$q$,
         torny_rls.game_id(), torny_rls.active_id(), torny_rls.active_id()),
  $q$values (3, true, false)$q$,
  'a correction: the server''s number, and a stamp newer than the phone''s');
select is(
  (select strokes from public.scores
    where game_id = torny_rls.game_id() and user_id = torny_rls.active_id() and hole_number = 1),
  3, 'the row on the server is as it was');
-- A reply without entered_by stops the whole queue on the phone.
select results_eq(
  format($q$select a.entered_by, b.entered_by is not null
              from public.upsert_score_if_newer(%1$L, %2$L, 3, 5, %2$L, now()) a,
                   public.upsert_score_if_newer(%1$L, %2$L, 1, 5, %2$L, now() + interval '1 second') b$q$,
         torny_rls.game_id(), torny_rls.active_id()),
  format($q$values (%L::uuid, true)$q$, torny_rls.active_id()),
  'the answer says who entered the stroke, also when the server has no row');
select throws_ok(
  format($q$select * from public.upsert_score_if_newer(%1$L, %2$L, 1, 5, %2$L, now() + interval '1 hour')$q$,
         torny_rls.game_id(), torny_rls.active_id()),
  '42501', 'client_updated_at too far in the future — possible LWW poisoning attempt (scores.client_updated_at)',
  'a phone with a wrong clock is told so before the team is asked');
select is(
  (select was_applied from public.upsert_score_if_newer(
     torny_rls.game_id(), torny_rls.active_id(), 11, 6, torny_rls.active_id(), now() + interval '1 second')),
  true, 'an own-ball hole is saved as before');
select is(
  (select count(*)::int from public.scores
    where game_id = torny_rls.game_id() and user_id = torny_rls.active_id() and hole_number in (2, 3)),
  0, 'nothing was written');

select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.try_insert_score(torny_rls.active_id(), 4), 'the organiser is refused on a shared hole');
select ok(not torny_rls.try_update_score(torny_rls.active_id(), 1), 'also for a correction');
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 12), 'and writes on an own-ball hole');

-- May read the round, but not write in it: the answers from before the rule. A
-- player in another flight, with five in play so the round is not one flight.
select torny_rls.as_service();
update public.game_players set withdrawn_at = null, flight_number = 2
 where game_id = torny_rls.game_id() and user_id = torny_rls.withdrawn_id();
select torny_rls.as_user(torny_rls.withdrawn_id());
select throws_ok(
  format($q$select * from public.upsert_score_if_newer(%L, %L, 8, 5, %L, now())$q$,
         torny_rls.game_id(), torny_rls.active_id(), torny_rls.withdrawn_id()),
  '42501', 'new row violates row-level security policy for table "scores"',
  'without the right to write, a first stroke gets the policy''s own error');
select results_eq(
  format($q$select strokes, was_applied from public.upsert_score_if_newer(%L, %L, 1, 5, %L, now() + interval '1 second')$q$,
         torny_rls.game_id(), torny_rls.active_id(), torny_rls.withdrawn_id()),
  $q$values (null::int, null::boolean)$q$,
  'and a correction gets the empty answer');

-- The row holds what the organiser entered, and the player asks: the answer names
-- the one who entered the number it shows.
select torny_rls.as_service();
update public.game_players set withdrawn_at = now(), flight_number = 1
 where game_id = torny_rls.game_id() and user_id = torny_rls.withdrawn_id();
update public.scores set entered_by = torny_rls.outsider_id()
 where game_id = torny_rls.game_id() and user_id = torny_rls.active_id() and hole_number = 1;
select torny_rls.as_user(torny_rls.active_id());
select is(
  (select entered_by from public.upsert_score_if_newer(
     torny_rls.game_id(), torny_rls.active_id(), 1, 5, torny_rls.active_id(), now() + interval '1 second')),
  torny_rls.outsider_id(), 'the answer says who entered the number on the server, not who asked');
select torny_rls.as_user(torny_rls.outsider_id());
select results_eq(
  format($q$select strokes, client_updated_at > now() + interval '1 second', was_applied
              from public.upsert_score_if_newer(%L, %L, 1, 5, %L, now() + interval '1 second')$q$,
         torny_rls.game_id(), torny_rls.active_id(), torny_rls.outsider_id()),
  $q$values (3, true, false)$q$,
  'the organiser''s correction gets the same answer as a player''s');

select torny_rls.as_user(torny_rls.flightmate_id());
select ok(torny_rls.try_insert_score(torny_rls.flightmate_id(), 2), 'the other team keeps its shared hole open');

select torny_rls.as_user(torny_rls.admin_id());
select ok(torny_rls.try_insert_score(torny_rls.active_id(), 5), 'a global admin passes, as on a delivered card');
select ok(torny_rls.try_update_score(torny_rls.active_id(), 5), 'also for a correction');
select is(
  (select was_applied from public.upsert_score_if_newer(
     torny_rls.game_id(), torny_rls.active_id(), 5, 6, torny_rls.admin_id(), now() + interval '1 minute')),
  true, 'and through the app''s own way of writing');

-- ── The player's own card is delivered too ──────────────────────────────────
select torny_rls.as_service();
update public.game_players set submitted_at = now()
 where game_id = torny_rls.game_id() and user_id = torny_rls.active_id();
select torny_rls.as_user(torny_rls.active_id());
select results_eq(
  format($q$select a.was_applied, b.was_applied
              from public.upsert_score_if_newer(%1$L, %2$L, 3, 5, %2$L, now()) a,
                   public.upsert_score_if_newer(%1$L, %2$L, 1, 5, %2$L, now() + interval '1 second') b$q$,
         torny_rls.game_id(), torny_rls.active_id()),
  $q$values (null::boolean, null::boolean)$q$,
  'the empty answer, as on any delivered card');
select torny_rls.as_service();
update public.game_players set submitted_at = null
 where game_id = torny_rls.game_id() and user_id = torny_rls.active_id();

-- ── The scoring link ────────────────────────────────────────────────────────
select torny_rls.as_service();
select is(torny_rls.link_outcome(torny_rls.active_id(), 6), 'locked', 'the link answers locked on a shared hole');
create or replace function torny_rls.link_resend(p_strokes int, p_later interval) returns text language sql as $$
  select outcome from public.save_scoring_link_strokes(repeat('a', 27), (
    select jsonb_build_array(jsonb_build_object('player_id', s.user_id, 'hole', s.hole_number,
             'strokes', p_strokes, 'client_updated_at', s.client_updated_at + p_later))
      from public.scores s
     where s.game_id = torny_rls.game_id() and s.user_id = torny_rls.active_id() and s.hole_number = 1));
$$;
select is(torny_rls.link_resend(3, '0'), 'newer_exists', 'a stroke the server has is no refusal when it is sent again');
select is(torny_rls.link_resend(7, '-1 minute'), 'newer_exists', 'nor is one older than the server''s');
select is(torny_rls.link_resend(3, '1 minute'), 'newer_exists', 'nor the same number with a later stamp');
select is(torny_rls.link_resend(7, '1 minute'), 'locked', 'a later stroke with another number is');
select is(
  (select strokes from public.scores
    where game_id = torny_rls.game_id() and user_id = torny_rls.active_id() and hole_number = 1),
  3, 'and the row is as it was');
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

-- ── Who opens it again ──────────────────────────────────────────────────────
select torny_rls.as_service();
create or replace function torny_rls.try_reopen(p_players uuid[]) returns boolean language plpgsql as $$
  declare v_rows int;
  begin
    update public.game_players
       set submitted_at = null, approved_at = null, approved_by_user_id = null
     where game_id = torny_rls.game_id() and user_id = any (p_players);
    get diagnostics v_rows = row_count;
    return v_rows = cardinality(p_players);
  exception when insufficient_privilege then return false;
  end;
$$;
update public.games set created_by = torny_rls.outsider_id() where id = torny_rls.game_id();
update public.game_players set submitted_at = now()
 where game_id = torny_rls.game_id() and user_id in (torny_rls.submitted_id(), torny_rls.active_id());
select torny_rls.as_user(torny_rls.submitted_id());
select ok(not torny_rls.try_reopen(array[torny_rls.submitted_id()]), 'a player does not open a shared card');
-- flightmate_id may write these columns on the row (0106); see best ball below.
select torny_rls.as_user(torny_rls.flightmate_id());
select ok(not torny_rls.try_reopen(array[torny_rls.submitted_id()]), 'and nobody else in the flight does');
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.try_reopen(array[torny_rls.submitted_id()]), 'the organiser does not open half a team');
select ok(torny_rls.try_reopen(array[torny_rls.submitted_id(), torny_rls.active_id()]), 'and opens the whole team');
select torny_rls.as_service();
update public.game_players set submitted_at = now()
 where game_id = torny_rls.game_id() and user_id in (torny_rls.submitted_id(), torny_rls.active_id());
select torny_rls.as_user(torny_rls.admin_id());
select ok(torny_rls.try_reopen(array[torny_rls.submitted_id()]), 'a global admin opens one card alone');
select torny_rls.as_service();
select torny_rls.set_mode('best_ball');
update public.game_players set submitted_at = now()
 where game_id = torny_rls.game_id() and user_id = torny_rls.submitted_id();
select torny_rls.as_user(torny_rls.flightmate_id());
select ok(torny_rls.try_reopen(array[torny_rls.submitted_id()]), 'without a shared ball the flight still sends a card back');
select torny_rls.as_service();
update public.game_players set submitted_at = now()
 where game_id = torny_rls.game_id() and user_id = torny_rls.submitted_id();
select torny_rls.as_user(torny_rls.outsider_id());
select ok(torny_rls.try_reopen(array[torny_rls.submitted_id()]), 'without a shared ball a card is opened alone, as before');
select torny_rls.as_service();
-- A teammate who delivered and then withdrew stays out: the row is frozen.
select torny_rls.set_mode('greensome_matchplay');
update public.game_players set submitted_at = now()
 where game_id = torny_rls.game_id()
   and user_id in (torny_rls.submitted_id(), torny_rls.active_id(), torny_rls.withdrawn_id());
select torny_rls.as_user(torny_rls.outsider_id());
select ok(torny_rls.try_reopen(array[torny_rls.submitted_id(), torny_rls.active_id()]),
  'the organiser opens the active cards, past a withdrawn teammate who has delivered');

-- Formats that share a ball on some holes only: every player delivers their own card.
select torny_rls.as_service();
select torny_rls.set_mode('patsome');
update public.game_players set submitted_at = now()
 where game_id = torny_rls.game_id() and user_id in (torny_rls.submitted_id(), torny_rls.active_id());
select torny_rls.as_user(torny_rls.flightmate_id());
select ok(not torny_rls.try_reopen(array[torny_rls.submitted_id(), torny_rls.active_id()]), 'patsome: nobody in the flight opens the cards');
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.try_reopen(array[torny_rls.submitted_id()]), 'patsome: the organiser does not open half a team');
select ok(torny_rls.try_reopen(array[torny_rls.submitted_id(), torny_rls.active_id()]), 'patsome: and opens the whole team');

select torny_rls.as_service();
update public.games
   set game_mode = 'solo_strokeplay',
       mode_config = '{"kind":"solo_strokeplay","team_size":1,"team_ball":[{"from":10,"to":18,"format":"foursomes_matchplay"}]}'
 where id = torny_rls.game_id();
update public.game_players set submitted_at = now()
 where game_id = torny_rls.game_id() and user_id in (torny_rls.submitted_id(), torny_rls.active_id());
select torny_rls.as_user(torny_rls.flightmate_id());
select ok(not torny_rls.try_reopen(array[torny_rls.submitted_id(), torny_rls.active_id()]), 'round card with team ball: nobody in the flight opens the cards');
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.try_reopen(array[torny_rls.submitted_id()]), 'round card with team ball: the organiser does not open half a team');
select ok(torny_rls.try_reopen(array[torny_rls.submitted_id(), torny_rls.active_id()]), 'round card with team ball: and opens the whole team');
select torny_rls.as_service();
update public.game_players set submitted_at = now()
 where game_id = torny_rls.game_id()
   and user_id in (torny_rls.submitted_id(), torny_rls.active_id(), torny_rls.flightmate_id());
select torny_rls.as_user(torny_rls.outsider_id());
select ok(torny_rls.try_reopen(array[torny_rls.submitted_id(), torny_rls.active_id()]),
  'the organiser opens the whole team while the other team''s card is delivered');
select torny_rls.as_service();
update public.game_players set submitted_at = null
 where game_id = torny_rls.game_id() and user_id = torny_rls.flightmate_id();

select torny_rls.as_service();
select torny_rls.set_mode('greensome_matchplay');
update public.games set created_by = torny_rls.admin_id() where id = torny_rls.game_id();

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
select ok(
  not exists (select 1 from generate_series(1, 9) as h(hole) where public.team_shares_ball_on_hole(
    'solo_strokeplay', '{"team_ball":[{"from":10,"to":18,"format":"foursomes_matchplay"}]}', h.hole))
  and public.team_shares_ball_on_hole('solo_strokeplay', '{"team_ball":[{"from":10,"to":18,"format":"foursomes_matchplay"}]}', 10),
  'a stretch that starts after hole 1: own ball before it, shared from its first hole');

-- ── Who may ask ─────────────────────────────────────────────────────────────
select torny_rls.as_service();
update public.games set status = 'active', ended_at = null where id = torny_rls.game_id();
update public.game_players set submitted_at = null
 where game_id = torny_rls.game_id() and user_id = torny_rls.active_id();
update public.tournaments set created_by = torny_rls.admin_id() where id = torny_rls.cup_id();
select torny_rls.as_user(torny_rls.active_id());
select ok(public.team_has_delivered(torny_rls.game_id(), torny_rls.active_id(), 1), 'a player on the card is answered');
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not public.team_has_delivered(torny_rls.game_id(), torny_rls.active_id(), 1),
  'somebody who cannot read the round is told no');
select throws_ok(
  format($q$select * from public.upsert_score_if_newer(%L, %L, 8, 5, %L, now())$q$,
         torny_rls.game_id(), torny_rls.active_id(), torny_rls.outsider_id()),
  '42501', null, 'and their stroke is refused with an error, as before');
-- An expired session: the policy's own error, not one about the function.
select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  format($q$select * from public.upsert_score_if_newer(%L, %L, 8, 5, %L, now())$q$,
         torny_rls.game_id(), torny_rls.active_id(), torny_rls.active_id()),
  '42501', 'new row violates row-level security policy for table "scores"',
  'a phone whose session has run out keeps its stroke');
select torny_rls.as_service();
select ok(not has_function_privilege('anon', 'public.team_has_delivered(uuid, uuid, integer)', 'execute')
      and not has_function_privilege('anon', 'public.team_shares_ball_on_hole(text, jsonb, integer)', 'execute')
      and not has_function_privilege('authenticated', 'public.team_shares_ball_on_hole(text, jsonb, integer)', 'execute'),
  'anon asks neither function, and a signed-in client only the one the policies call');
select ok(not has_function_privilege('authenticated', 'public.save_scoring_link_strokes(text, jsonb)', 'execute'),
  'the link function is still for the service role only');

select * from finish();
rollback;
