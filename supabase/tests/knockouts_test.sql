-- supabase/tests/knockouts_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- A knockout for eight or sixteen players over two rounds (migration 0289, #3199).
--
-- A ball is an ordinary `mini_cup` game with four players. `knockouts` and
-- `knockout_balls` tie the balls together, and only two functions write there.
--
--   A. who reads, and that nobody signed in writes
--   B. link_knockout_round, round 1
--   C. link_knockout_round, round 2
--   D. award_knockout_match
--   E. the name, and what follows a deleted ball
--   F. a player is in one ball per round, also after the balls are linked
--   G. a linked ball stands alone: no repeat, no cup, no league, one start time
--
-- Each refusal starts from a knockout that would have been accepted: the helper
-- `ko_try` builds it, applies one change, calls the function and answers with
-- the error word. Everything it did is rolled back, so no case leans on another.
-- A call that goes through answers 'accepted'.
--
-- pgTAP has one connection, so two calls at once cannot be tested here. Case C2
-- holds the half that can: round 2 locks every ball of round 1.
--
-- One word has no case here: `knockout_write`. It stands behind the counts of the
-- rows each write touched, and everything that could make them differ is refused
-- by an earlier word. It is there for a later change to the function.
--
-- Depends on 0289. Run via: supabase test db (see supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;
create extension if not exists pgrowlocks with schema extensions;

select plan(170);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

-- ── Fixtures ─────────────────────────────────────────────────────────────────
-- Sixteen players, and five possible balls per round. active_id made it all.
create or replace function torny_rls.ko_id() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-000000289000'::uuid $$;
create or replace function torny_rls.ko_user(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-a000-0000002891' || lpad(n::text, 2, '0'))::uuid $$;
create or replace function torny_rls.ko_ball(p_round int, p_ball int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-a000-0000002892' || (p_round * 10 + p_ball)::text)::uuid $$;

insert into auth.users (id, instance_id, aud, role, email)
select torny_rls.ko_user(n), '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
       'ko-' || n || '@example.test'
  from generate_series(1, 16) n;

create or replace function torny_rls.ko_config(p_size int, p_round int, p_ball int) returns jsonb
  language sql immutable as $$
  select jsonb_build_object(
    'kind', 'mini_cup', 'team_size', 1, 'teams_count', 4, 'tie', 'last_hole_won',
    'match_strokes', 'difference', 'par_strokes', 'difference',
    'bracket', jsonb_build_object('size', p_size, 'round', p_round, 'ball', p_ball),
    'matches', case when p_size = 8 and p_round = 2 then
      '[{"id":"final","from":1,"to":18,"sides":[{"seat":1},{"seat":2}]},
        {"id":"bronze","from":1,"to":18,"sides":[{"seat":3},{"seat":4}]}]'::jsonb
    else
      '[{"id":"sf1","from":1,"to":9,"sides":[{"seat":1},{"seat":2}]},
        {"id":"sf2","from":1,"to":9,"sides":[{"seat":3},{"seat":4}]},
        {"id":"final","from":10,"to":18,"sides":[{"winner_of":"sf1"},{"winner_of":"sf2"}]},
        {"id":"bronze","from":10,"to":18,"sides":[{"loser_of":"sf1"},{"loser_of":"sf2"}]}]'::jsonb
    end)
$$;

-- Four balls as drafts. In round 1 ball 1 has player 1–4, ball 2 has 5–8, and so
-- on. In round 2 the players meet by their place in the ball, here their seat.
create or replace function torny_rls.ko_drafts(p_size int, p_round int) returns void
  language sql as $$
  insert into public.games (id, name, course_id, tee_box_id, scheduled_tee_off_at, status, game_mode, mode_config, created_by)
  select torny_rls.ko_ball(p_round, b), 'KO ' || p_round || '-' || b, torny_rls.course_id(), torny_rls.tee_box_id(),
         '2027-05-01 08:00+00'::timestamptz + b * interval '10 minutes', 'draft', 'mini_cup',
         torny_rls.ko_config(p_size, p_round, b), torny_rls.active_id()
    from generate_series(1, 4) b;

  insert into public.game_players (game_id, user_id, team_number, flight_number)
  select torny_rls.ko_ball(p_round, b), torny_rls.ko_user(
           case when p_round = 1 then (b - 1) * 4 + s
                when p_size = 16 then (s - 1) * 4 + b
                -- 1A–1B and 2A–2B in ball 1, 3A–3B and 4A–4B in ball 2
                when b <= 2 then (b - 1) * 2 + (s + 1) / 2 + ((s + 1) % 2) * 4
                else (b - 1) * 4 + s end), s, 1
    from generate_series(1, 4) b, generate_series(1, 4) s;
$$;

create or replace function torny_rls.ko_row(p_size int, p_for text) returns jsonb
  language sql immutable as $$
  select jsonb_build_object('name', 'KO test', 'created_by', torny_rls.active_id(), 'size', p_size,
                            'tie', 'last_hole_won', 'draw', 'random', 'round2_for', p_for)
$$;

create or replace function torny_rls.ko_games(p_round int, p_count int) returns uuid[]
  language sql immutable as $$
  select array_agg(torny_rls.ko_ball(p_round, b) order by b) from generate_series(1, p_count) b
$$;

-- What the server read about round 1 when it worked out the order. The place in
-- the ball is the seat.
create or replace function torny_rls.ko_previous() returns jsonb
  language sql stable as $$
  select jsonb_agg(jsonb_build_object(
           'game_id', g.id, 'ended_at', g.ended_at, 'mode_config', g.mode_config,
           -- 3rd, 1st, 4th and 2nd seat: neither the order of the seats nor of the ids.
           'places', (select jsonb_agg(gp.user_id order by (array[2, 4, 1, 3])[gp.team_number]) from public.game_players gp
                       where gp.game_id = g.id and gp.withdrawn_at is null))
         order by b.ball_no)
    from public.knockout_balls b join public.games g on g.id = b.game_id
   where b.knockout_id = torny_rls.ko_id() and b.round_no = 1
$$;

create or replace function torny_rls.ko_finish(p_round int) returns void
  language sql as $$
  update public.games g set status = 'active', started_at = now() - interval '4 hours'
    from public.knockout_balls b where b.game_id = g.id and b.knockout_id = torny_rls.ko_id() and b.round_no = p_round;
  update public.games g set status = 'finished', ended_at = '2027-05-01 12:00:00.123456+00'
    from public.knockout_balls b where b.game_id = g.id and b.knockout_id = torny_rls.ko_id() and b.round_no = p_round;
$$;

-- Everything up to the call for the given round, ready to be accepted.
create or replace function torny_rls.ko_until(p_round int, p_size int default 8, p_for text default 'all') returns void
  language plpgsql as $$
  begin
    perform torny_rls.ko_drafts(p_size, 1);
    if p_round = 2 then
      perform public.link_knockout_round(torny_rls.ko_id(), 1, torny_rls.ko_games(1, p_size / 4), torny_rls.ko_row(p_size, p_for), null);
      perform torny_rls.ko_finish(1);
      perform torny_rls.ko_drafts(p_size, 2);
    end if;
  end;
$$;

-- The error word from one call, or 'accepted'. `p_change` runs after the server
-- has read round 1. `p_row` and `p_edit` are laid over the knockout row and over
-- what was read about the first ball.
create or replace function torny_rls.ko_try(
  p_round int, p_change text default null, p_balls int default 2, p_size int default 8,
  p_for text default 'all', p_row jsonb default '{}', p_edit jsonb default '{}'
) returns text
  language plpgsql as $$
  declare
    v_previous jsonb;
  begin
    begin
      perform torny_rls.ko_until(p_round, p_size, p_for);
      if p_round = 2 then
        v_previous := torny_rls.ko_previous();
        v_previous := jsonb_set(v_previous, '{0}', (v_previous -> 0) || p_edit);
      end if;
      if p_change is not null then execute p_change; end if;
      perform public.link_knockout_round(
        torny_rls.ko_id(), p_round, torny_rls.ko_games(p_round, p_balls),
        case when p_round = 1 then torny_rls.ko_row(p_size, p_for) || p_row end, v_previous);
      raise exception 'accepted';
    exception when others then
      return sqlerrm;
    end;
  end;
$$;

-- The same for one award: a finished round 1, one change, then the call.
create or replace function torny_rls.ko_try_award(p_change text, p_game uuid, p_match text, p_seat int) returns text
  language plpgsql as $$
  begin
    begin
      perform torny_rls.ko_until(2);
      if p_change is not null then execute p_change; end if;
      perform public.award_knockout_match(p_game, p_match, p_seat);
      raise exception 'accepted';
    exception when others then
      return sqlerrm;
    end;
  end;
$$;

create or replace function torny_rls.as_server() returns void language plpgsql as $$
  begin
    perform set_config('role', 'service_role', true);
    perform set_config('request.jwt.claims', null, true);
  end;
$$;

grant usage on schema torny_rls to authenticated, anon, service_role;
grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- ── B. Round 1 ───────────────────────────────────────────────────────────────
-- (first, since A reads what it writes)
select is(torny_rls.ko_try(1), 'accepted', 'B1: two balls of four make round 1 for eight');
select is(torny_rls.ko_try(1, p_balls => 1), 'knockout_ball_count', 'B2: one ball is too few for eight');
select is(torny_rls.ko_try(1, p_balls => 3), 'knockout_ball_count', 'B3: three are too many');
select is(torny_rls.ko_try(1, p_balls => 4, p_size => 16), 'accepted', 'B4: sixteen have four balls');
select is(torny_rls.ko_try(1, p_balls => 3, p_size => 16), 'knockout_ball_count', 'B5: not three');
select is(torny_rls.ko_try(1, p_balls => 2, p_size => 16), 'knockout_ball_count', 'B6: and not two');
select is(torny_rls.ko_try(1, p_for => 'top_four'), 'accepted', 'B7: round 1 is the same when only the top four go on');

select is(torny_rls.ko_try(1,
  $$ update public.game_players set user_id = torny_rls.ko_user(1) where game_id = torny_rls.ko_ball(1, 2) and team_number = 1 $$),
  'knockout_player_twice', 'B8: a player is not in two balls');
select is(torny_rls.ko_try(1,
  $$ delete from public.game_players where game_id = torny_rls.ko_ball(1, 2) and team_number = 4 $$),
  'knockout_ball_seats', 'B9: a ball with three players is refused');
select is(torny_rls.ko_try(1,
  $$ update public.game_players set withdrawn_at = now() where game_id = torny_rls.ko_ball(1, 2) and team_number = 4 $$),
  'knockout_ball_seats', 'B10: so is one where the fourth has withdrawn');
select is(torny_rls.ko_try(1,
  $$ update public.game_players set team_number = 3 where game_id = torny_rls.ko_ball(1, 2) and team_number = 4 $$),
  'knockout_ball_seats', 'B11: and one with two players in a seat');
select is(torny_rls.ko_try(1,
  $$ insert into public.game_players (game_id, user_id) values (torny_rls.ko_ball(1, 2), torny_rls.ko_user(16)) $$),
  'knockout_ball_seats', 'B12: and one with a fifth player');

select is(torny_rls.ko_try(1, $$ update public.games set course_id = null where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_plan', 'B13: a ball needs a course');
select is(torny_rls.ko_try(1, $$ update public.games set tee_box_id = null where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_plan', 'B14: and a tee');
select is(torny_rls.ko_try(1, $$ update public.games set scheduled_tee_off_at = null where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_plan', 'B15: and a tee time');

select is(torny_rls.ko_try(1, $$ delete from public.games where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_not_found', 'B16: a ball that is gone is refused');
select is(torny_rls.ko_try(1, $$ update public.games set status = 'scheduled' where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_kind', 'B17: a game that is no longer a draft is refused');
select is(torny_rls.ko_try(1, $$ update public.games set game_mode = 'skins' where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_kind', 'B18: so is another format');
select is(torny_rls.ko_try(1, $$ update public.games set repeat_weekly = true where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_kind', 'B19: and a game that repeats every week');
select is(torny_rls.ko_try(1,
  $$ insert into public.tournaments (id, name, team_1_name, team_2_name, created_by) values ('00000000-0000-4000-a000-000000289900', 'KO cup', 'A', 'B', torny_rls.active_id());
     update public.games set tournament_id = '00000000-0000-4000-a000-000000289900' where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_kind', 'B20: and a cup match');
select is(torny_rls.ko_try(1, $$ update public.games set source_game_id = torny_rls.game_id() where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_kind', 'B40: and a side game of another round');
select is(torny_rls.ko_try(1,
  $$ insert into public.leagues (id, name, season_start, season_end, standings_model, course_scope, status, created_by)
       values ('00000000-0000-4000-a000-000000289901', 'KO league', current_date, current_date + 30, 'total', 'multi_course', 'active', torny_rls.active_id());
     insert into public.league_rounds (id, league_id, label, sequence, opens_at, closes_at, original_closes_at)
       values ('00000000-0000-4000-a000-000000289902', '00000000-0000-4000-a000-000000289901', 'Runde 1', 1, now(), now() + interval '1 day', now() + interval '1 day');
     update public.games set league_round_id = '00000000-0000-4000-a000-000000289902' where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_kind', 'B41: and a league round');
select is(torny_rls.ko_try(1, $$ update public.games set created_by = torny_rls.outsider_id() where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_owner', 'B21: every ball belongs to the one who made the knockout');
select is(torny_rls.ko_try(1, $$ update public.games set mode_config = jsonb_set(mode_config, '{tie}', '"fewest_strokes"') where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_tie', 'B22: the rule for a halved match is the same everywhere');
select is(torny_rls.ko_try(1, $$ update public.games set hcp_allowance_pct = 90 where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_allowance', 'B23: so is the share of the handicap');

select is(torny_rls.ko_try(1, $$ update public.games set mode_config = jsonb_set(mode_config, '{bracket,ball}', '1') where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_bracket', 'B24: the setup must say the ball it is linked as');
select is(torny_rls.ko_try(1, $$ update public.games set mode_config = jsonb_set(mode_config, '{bracket,round}', '2') where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_bracket', 'B25: and the round');
select is(torny_rls.ko_try(1, $$ update public.games set mode_config = jsonb_set(mode_config, '{bracket,size}', '16') where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_bracket', 'B26: and the size');
select is(torny_rls.ko_try(1, $$ update public.games set mode_config = mode_config - 'bracket' where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_bracket', 'B27: a setup for four alone is refused');
select is(torny_rls.ko_try(1, $$ update public.games set mode_config = mode_config || '{"awarded":[{"match":"sf1","seat":1}]}' where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_bracket', 'B28: and one that already has a decided match');

select ok(torny_rls.ko_try(1, p_row => '{"size": 4}') like '%knockouts_size_check%', 'B29: a knockout for four has no row here');
select ok(torny_rls.ko_try(1, p_row => '{"tie": "coin"}') like '%knockouts_tie_check%', 'B30: an unknown tie rule is refused');
select ok(torny_rls.ko_try(1, p_row => '{"draw": "stars"}') like '%knockouts_draw_check%', 'B31: an unknown draw is refused');
select ok(torny_rls.ko_try(1, p_row => '{"round2_for": "some"}') like '%knockouts_round2_for_check%', 'B32: an unknown answer to who plays round 2 is refused');
select throws_ok(
  $$ select public.link_knockout_round(torny_rls.ko_id(), 3, torny_rls.ko_games(1, 2), null, null) $$,
  'P0001', 'knockout_round_no', 'B33: there is no round 3');
select throws_ok(
  $$ select public.link_knockout_round(torny_rls.ko_id(), 2, torny_rls.ko_games(1, 2), null, '[]') $$,
  'P0001', 'knockout_not_found', 'B34: round 2 needs a knockout');

select is(torny_rls.ko_try(1, p_row => '{"name": "Kuk"}'), 'blocked_word', 'E1: a name with a blocked word is refused');
select is(torny_rls.ko_try(1, p_row => jsonb_build_object('name', repeat('a', 121))), 'text_too_long', 'E2: so is a name over 120 characters');
select is(torny_rls.ko_try(1, p_row => jsonb_build_object('name', repeat('a', 120))), 'accepted', 'E3: 120 is fine');

-- ── The knockout the rest of the file reads. The server's own role writes it.
select torny_rls.ko_drafts(8, 1);
select torny_rls.as_server();
select is(
  public.link_knockout_round(torny_rls.ko_id(), 1, torny_rls.ko_games(1, 2), torny_rls.ko_row(8, 'all'), null),
  2, 'B35: the server links round 1 and is told how many balls it linked');
select torny_rls.as_service();
select results_eq(
  $$ select b.round_no::int, b.ball_no::int, b.game_id, g.status::text, b.places is null
       from public.knockout_balls b join public.games g on g.id = b.game_id
      where b.knockout_id = torny_rls.ko_id() order by 1, 2 $$,
  $$ values (1, 1, torny_rls.ko_ball(1, 1), 'scheduled', true), (1, 2, torny_rls.ko_ball(1, 2), 'scheduled', true) $$,
  'B36: the balls are linked in order and scheduled, and no order is locked yet');
select results_eq(
  $$ select name, created_by, size::int, tie, draw, round2_for from public.knockouts where id = torny_rls.ko_id() $$,
  $$ values ('KO test'::text, torny_rls.active_id(), 8, 'last_hole_won'::text, 'random'::text, 'all'::text) $$,
  'B37: the knockout row holds what was sent');
select throws_ok(
  $$ select public.link_knockout_round(torny_rls.ko_id(), 1, torny_rls.ko_games(1, 2), torny_rls.ko_row(8, 'all'), null) $$,
  'P0001', 'knockout_round_exists', 'B38: a second call for round 1 is refused');
select throws_ok(
  $$ select public.link_knockout_round('00000000-0000-4000-a000-000000289001', 1, torny_rls.ko_games(1, 2), torny_rls.ko_row(8, 'all'), null) $$,
  'P0001', 'knockout_ball_kind', 'B39: a linked ball does not go into another knockout');

-- ── A. Who reads, and that nobody signed in writes ───────────────────────────
-- Player 1 is in ball A, player 5 in ball B. outsider_id is in neither. withdrawn_id
-- plays in a ball of another knockout.
insert into public.game_players (game_id, user_id) values (torny_rls.ko_ball(1, 3), torny_rls.withdrawn_id());
insert into public.knockouts (id, name, created_by, size, tie, draw, round2_for)
  values ('00000000-0000-4000-a000-000000289002', 'KO other', torny_rls.flightmate_id(), 8, 'last_hole_won', 'random', 'all');
insert into public.knockout_balls (knockout_id, round_no, ball_no, game_id)
  values ('00000000-0000-4000-a000-000000289002', 1, 1, torny_rls.ko_ball(1, 3));
update public.games set status = 'scheduled' where id = torny_rls.ko_ball(1, 3);
update public.games set status = 'active', started_at = now() where id in (torny_rls.ko_ball(1, 1), torny_rls.ko_ball(1, 2));
insert into public.scores (game_id, user_id, hole_number, strokes, entered_by, client_updated_at) values
  (torny_rls.ko_ball(1, 1), torny_rls.ko_user(1), 1, 4, torny_rls.ko_user(1), now()),
  (torny_rls.ko_ball(1, 2), torny_rls.ko_user(5), 1, 4, torny_rls.ko_user(5), now());

create or replace function torny_rls.ko_seen() returns text language sql stable as $$
  select (select count(*) from public.knockouts where id = torny_rls.ko_id()) || ' knockout, '
      || (select count(*) from public.knockout_balls where knockout_id = torny_rls.ko_id()) || ' balls'
$$;
grant execute on function torny_rls.ko_seen() to authenticated, anon;

select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.ko_seen(), '1 knockout, 2 balls', 'A1: the one who made it sees it');
select torny_rls.as_user(torny_rls.ko_user(1));
select is(torny_rls.ko_seen(), '1 knockout, 2 balls', 'A2: a player in ball A sees the knockout and both balls');
select is((select count(*)::int from public.scores where game_id = torny_rls.ko_ball(1, 1)), 1, 'A3: and the strokes in the own ball');
select is((select count(*)::int from public.scores where game_id = torny_rls.ko_ball(1, 2)), 0, 'A4: but none from ball B');
select torny_rls.as_user(torny_rls.ko_user(5));
select is(torny_rls.ko_seen(), '1 knockout, 2 balls', 'A5: a player in ball B sees the same');
select torny_rls.as_user(torny_rls.admin_id());
select is(torny_rls.ko_seen(), '1 knockout, 2 balls', 'A6: so does a global admin');
select torny_rls.as_user(torny_rls.outsider_id());
select is(torny_rls.ko_seen(), '0 knockout, 0 balls', 'A7: a stranger sees nothing');
select ok(not public.can_view_knockout(torny_rls.ko_id()), 'A8: and gets no from can_view_knockout');
select torny_rls.as_user(torny_rls.withdrawn_id());
select ok(public.can_view_knockout('00000000-0000-4000-a000-000000289002'), 'A21: a player in another knockout reads that one');
select is(torny_rls.ko_seen(), '0 knockout, 0 balls', 'A22: and nothing of this one');

select torny_rls.as_service();
update public.games set status = 'draft' where id = torny_rls.ko_ball(1, 2);
select torny_rls.as_user(torny_rls.ko_user(5));
select is(torny_rls.ko_seen(), '0 knockout, 0 balls', 'A20: a ball that is a draft gives its players nothing');

-- The one who made it has the most rights of the signed-in, and still writes nothing.
select torny_rls.as_user(torny_rls.active_id());
select throws_ok($$ insert into public.knockouts (id, name, created_by, size, tie, draw, round2_for)
  values (gen_random_uuid(), 'x', torny_rls.active_id(), 8, 'last_hole_won', 'random', 'all') $$, '42501', null, 'A9: nobody signed in adds a knockout');
select throws_ok($$ update public.knockouts set name = 'x' where id = torny_rls.ko_id() $$, '42501', null, 'A10: nor changes one');
select throws_ok($$ delete from public.knockouts where id = torny_rls.ko_id() $$, '42501', null, 'A11: nor deletes one');
select throws_ok($$ insert into public.knockout_balls (knockout_id, round_no, ball_no, game_id)
  values (torny_rls.ko_id(), 2, 1, torny_rls.ko_ball(1, 3)) $$, '42501', null, 'A12: nor links a ball');
select throws_ok($$ update public.knockout_balls set places = null where knockout_id = torny_rls.ko_id() $$, '42501', null, 'A13: nor changes a linked one');
select throws_ok($$ delete from public.knockout_balls where knockout_id = torny_rls.ko_id() $$, '42501', null, 'A14: nor takes one out');
select throws_ok($$ select public.link_knockout_round(torny_rls.ko_id(), 2, torny_rls.ko_games(2, 2), null, '[]') $$, '42501', null, 'A15: nor calls link_knockout_round');
select throws_ok($$ select public.award_knockout_match(torny_rls.ko_ball(1, 1), 'sf1', 1) $$, '42501', null, 'A16: nor award_knockout_match');
select set_config('role', 'anon', true), set_config('request.jwt.claims', null, true);
select throws_ok($$ select count(*) from public.knockouts $$, '42501', null, 'A17: signed out, the table cannot be read');
select throws_ok($$ select public.can_view_knockout(torny_rls.ko_id()) $$, '42501', null, 'A18: and the question cannot be asked');
select torny_rls.as_service();

-- Clean slate: from here ko_try builds round 1 itself.
delete from public.knockouts where id in (torny_rls.ko_id(), '00000000-0000-4000-a000-000000289002');
select is((select count(*)::int from public.games where id = any(torny_rls.ko_games(1, 4))), 4, 'A19: a deleted knockout leaves the games');
delete from public.games where id = any(torny_rls.ko_games(1, 4));

-- ── C. Round 2 ───────────────────────────────────────────────────────────────
select is(torny_rls.ko_try(2), 'accepted', 'C1: round 2 follows a finished round 1');

-- How many balls: the same table as in lib/knockout, for both sizes and both answers.
select is(torny_rls.ko_try(2, p_balls => 1), 'knockout_ball_count', 'C3: eight have two balls when all play');
select is(torny_rls.ko_try(2, p_balls => 1, p_for => 'top_four'), 'accepted', 'C4: and one for the top four');
select is(torny_rls.ko_try(2, p_balls => 2, p_for => 'top_four'), 'knockout_ball_count', 'C5: not two');
select is(torny_rls.ko_try(2, p_balls => 4, p_size => 16), 'accepted', 'C6: sixteen have four balls when all play');
select is(torny_rls.ko_try(2, p_balls => 1, p_size => 16), 'knockout_ball_count', 'C7: not one');
select is(torny_rls.ko_try(2, p_balls => 1, p_size => 16, p_for => 'top_four'), 'accepted', 'C8: and one for the top four');

select is(torny_rls.ko_try(2, $$ update public.games set status = 'active', ended_at = null where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_previous_not_finished', 'C9: a ball that is still being played stops round 2');
select is(torny_rls.ko_try(2, $$ update public.games set status = 'active', ended_at = null where id = torny_rls.ko_ball(1, 2);
     update public.games set status = 'finished', ended_at = '2027-05-01 12:00:00.123457+00' where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_previous_changed', 'C10: so does one that was opened and finished again');
select is(torny_rls.ko_try(2, $$ select public.award_knockout_match(torny_rls.ko_ball(1, 1), 'sf1', 2) $$),
  'knockout_previous_changed', 'C11: and one where the organiser decided a match after the order was worked out');
select is(torny_rls.ko_try(2, $$ delete from public.games where id = torny_rls.ko_ball(1, 2) $$),
  'knockout_ball_deleted', 'C12: a deleted ball in round 1 stops the knockout');
select is(torny_rls.ko_try(2, p_edit => jsonb_build_object('game_id', torny_rls.ko_ball(1, 2))),
  'knockout_previous_balls', 'C13: the order must be given for every ball in round 1');
select is(torny_rls.ko_try(2, p_edit => jsonb_build_object('places', jsonb_build_array(torny_rls.ko_user(1), torny_rls.ko_user(2), torny_rls.ko_user(3), torny_rls.ko_user(3)))),
  'knockout_places', 'C14: with each of the four once');
select is(torny_rls.ko_try(2, p_edit => jsonb_build_object('places', jsonb_build_array(torny_rls.ko_user(1), torny_rls.ko_user(2), torny_rls.ko_user(3), torny_rls.ko_user(5)))),
  'knockout_places', 'C15: and nobody from another ball');
select is(torny_rls.ko_try(2, p_edit => jsonb_build_object('places', jsonb_build_array(torny_rls.ko_user(1), torny_rls.ko_user(2), torny_rls.ko_user(3), torny_rls.ko_user(4), torny_rls.ko_user(9)))),
  'knockout_places', 'C25: nor a fifth');
select is(torny_rls.ko_try(2, p_edit => '{"places":null}'), 'knockout_places', 'C26: and the four must be given');
select is(torny_rls.ko_try(2, $$ update public.game_players set withdrawn_at = now() where game_id = torny_rls.ko_ball(1, 1) and team_number = 4 $$),
  'accepted', 'C24: an account deleted during the round keeps its place in the order');
select is(torny_rls.ko_try(2, $$ update public.games set hcp_allowance_pct = 90 where id = any(torny_rls.ko_games(2, 2)) $$),
  'knockout_ball_allowance', 'C16: the share of the handicap is the one from round 1');
select is(torny_rls.ko_try(2, $$ update public.game_players set user_id = torny_rls.ko_user(16) where game_id = torny_rls.ko_ball(2, 1) and team_number = 4 $$),
  'accepted', 'C17: another player can take the seat of one who cannot come');

select is(torny_rls.ko_try(2, $$ update public.game_players set withdrawn_at = now() - interval '4 hours' where game_id = torny_rls.ko_ball(1, 1) and team_number = 4 $$),
  'accepted', 'C28: also one that was deleted the moment the ball started');

-- The balls of round 2 meet the same questions as those of round 1.
select is(torny_rls.ko_try(2, $$ update public.games set created_by = torny_rls.outsider_id() where id = torny_rls.ko_ball(2, 2) $$),
  'knockout_ball_owner', 'C29: a ball in round 2 belongs to the one who made the knockout');
select is(torny_rls.ko_try(2, $$ update public.games set mode_config = jsonb_set(mode_config, '{tie}', '"fewest_strokes"') where id = torny_rls.ko_ball(2, 2) $$),
  'knockout_ball_tie', 'C30: has the same rule for a halved match');
select is(torny_rls.ko_try(2, $$ update public.games set mode_config = jsonb_set(mode_config, '{bracket,round}', '1') where id = torny_rls.ko_ball(2, 2) $$),
  'knockout_ball_bracket', 'C31: says which ball it is');
select is(torny_rls.ko_try(2, $$ update public.games set course_id = null, tee_box_id = null where id = torny_rls.ko_ball(2, 2) $$),
  'knockout_ball_plan', 'C32: has a course');
select is(torny_rls.ko_try(2, $$ delete from public.game_players where game_id = torny_rls.ko_ball(2, 2) and team_number = 4 $$),
  'knockout_ball_seats', 'C33: and has four players');

-- One that stands. A player who withdrew before the start kept the number of a seat.
select torny_rls.ko_drafts(8, 1);
insert into public.game_players (game_id, user_id, team_number, flight_number, withdrawn_at)
  values (torny_rls.ko_ball(1, 1), torny_rls.ko_user(9), 2, 1, now() - interval '1 day');
select public.link_knockout_round(torny_rls.ko_id(), 1, torny_rls.ko_games(1, 2), torny_rls.ko_row(8, 'all'), null);
select torny_rls.ko_finish(1);
select torny_rls.ko_drafts(8, 2);
select throws_ok(
  $$ select public.link_knockout_round(torny_rls.ko_id(), 2, torny_rls.ko_games(2, 2), null,
       jsonb_set(torny_rls.ko_previous(), '{0,places,3}', to_jsonb(torny_rls.ko_user(9)))) $$,
  'P0001', 'knockout_places', 'C27: who withdrew before the start has no place in the order');
select is(
  public.link_knockout_round(torny_rls.ko_id(), 2, torny_rls.ko_games(2, 2), null, torny_rls.ko_previous()),
  2, 'C18: round 2 is linked');
select ok(
  (select bool_and('For Update' = any(l.modes)) and count(*) = 2
     from extensions.pgrowlocks('public.games') l join public.games g on g.ctid = l.locked_row
    where g.id = any(torny_rls.ko_games(1, 2))),
  'C2: the call holds a row lock on every ball in round 1');
select results_eq(
  $$ select places from public.knockout_balls where knockout_id = torny_rls.ko_id() and round_no = 1 order by ball_no $$,
  $$ values (array[torny_rls.ko_user(3), torny_rls.ko_user(1), torny_rls.ko_user(4), torny_rls.ko_user(2)]),
            (array[torny_rls.ko_user(7), torny_rls.ko_user(5), torny_rls.ko_user(8), torny_rls.ko_user(6)]) $$,
  'C19: the order in each ball of round 1 is locked, as it was sent');
select throws_ok(
  $$ select public.link_knockout_round(torny_rls.ko_id(), 2, torny_rls.ko_games(2, 2), null, torny_rls.ko_previous()) $$,
  'P0001', 'knockout_round_exists', 'C20: a second call for round 2 is refused');
select throws_ok(
  $$ select public.award_knockout_match(torny_rls.ko_ball(1, 1), 'sf1', 1) $$,
  'P0001', 'knockout_next_round_exists', 'C21: and no match in round 1 can be decided any more');

-- Round 2 can be set up again when every ball in it is deleted.
delete from public.games where id = torny_rls.ko_ball(2, 1);
select throws_ok(
  $$ select public.link_knockout_round(torny_rls.ko_id(), 2, torny_rls.ko_games(2, 2), null, torny_rls.ko_previous()) $$,
  'P0001', 'knockout_round_exists', 'C22: with one ball left it is still set up');
delete from public.games where id = any(torny_rls.ko_games(2, 4));
select torny_rls.ko_drafts(8, 2);
select is(
  public.link_knockout_round(torny_rls.ko_id(), 2, torny_rls.ko_games(2, 2), null, torny_rls.ko_previous()),
  2, 'C23: with none left it can be set up again');
update public.games set status = 'active', started_at = now() where id = torny_rls.ko_ball(2, 1);
select torny_rls.as_server();
select is(
  public.award_knockout_match(torny_rls.ko_ball(2, 1), 'final', 1) -> 'awarded',
  '[{"match":"final","seat":1}]', 'C34: a match in round 2 can be decided, though round 1 no longer can');
select torny_rls.as_service();

-- ── D. A match the organiser decides ─────────────────────────────────────────
delete from public.knockouts where id = torny_rls.ko_id();
delete from public.games where id = any(torny_rls.ko_games(1, 4) || torny_rls.ko_games(2, 4));

select is(torny_rls.ko_try_award(null, torny_rls.ko_ball(1, 1), 'sf1', 2), 'accepted', 'D1: a match in a finished ball can be decided');
select is(torny_rls.ko_try_award($$ update public.games set status = 'active', ended_at = null where id = torny_rls.ko_ball(1, 1) $$,
  torny_rls.ko_ball(1, 1), 'final', 3), 'accepted', 'D2: so can one in a ball that is being played');
select is(torny_rls.ko_try_award($$ update public.games set status = 'scheduled', ended_at = null where id = torny_rls.ko_ball(1, 1) $$,
  torny_rls.ko_ball(1, 1), 'sf1', 1), 'knockout_ball_not_started', 'D3: but not before the ball has started');
select is(torny_rls.ko_try_award(null, torny_rls.ko_ball(1, 3), 'sf1', 1), 'knockout_ball_not_linked', 'D4: nor in a game outside a knockout');
select is(torny_rls.ko_try_award(null, torny_rls.ko_ball(1, 1), 'quarter', 1), 'knockout_award_match', 'D5: the match must be one the ball has');
select is(torny_rls.ko_try_award(null, torny_rls.ko_ball(1, 1), 'sf1', 5), 'knockout_award_seat', 'D6: and the seat one of the four');
select is(torny_rls.ko_try_award(null, torny_rls.ko_ball(1, 1), 'sf1', null), 'knockout_award_seat', 'D7: a missing seat is refused too');

select is(torny_rls.ko_try_award($$ update public.games set mode_config = mode_config || '{"awarded":null}' where id = torny_rls.ko_ball(1, 1) $$,
  torny_rls.ko_ball(1, 1), 'sf1', 1), 'accepted', 'D11: an empty list of decided matches is no obstacle');

select torny_rls.ko_until(2);
select torny_rls.as_server();
select is(
  public.award_knockout_match(torny_rls.ko_ball(1, 1), 'sf1', 1),
  torny_rls.ko_config(8, 1, 1) || '{"awarded":[{"match":"sf1","seat":1}]}',
  'D8: the server gets the setup back with the choice, and every other key as it was');
select public.award_knockout_match(torny_rls.ko_ball(1, 1), 'final', 3);
select public.award_knockout_match(torny_rls.ko_ball(1, 1), 'sf1', 2);
select torny_rls.as_service();
select is(
  (select mode_config from public.games where id = torny_rls.ko_ball(1, 1)),
  torny_rls.ko_config(8, 1, 1) || '{"awarded":[{"match":"final","seat":3},{"match":"sf1","seat":2}]}',
  'D9: a new choice for the same match takes the place of the old one');
select is(
  (select mode_config from public.games where id = torny_rls.ko_ball(1, 2)), torny_rls.ko_config(8, 1, 2),
  'D10: the other ball is untouched');

-- The share of the handicap is one choice for the whole knockout. A ball whose
-- share was changed on its own could never be followed by a round 2.
delete from public.knockouts where id = torny_rls.ko_id();
delete from public.games where id = any(torny_rls.ko_games(1, 4) || torny_rls.ko_games(2, 4));
select torny_rls.ko_until(1);
select public.link_knockout_round(torny_rls.ko_id(), 1, torny_rls.ko_games(1, 2), torny_rls.ko_row(8, 'all'), null);
select torny_rls.ko_drafts(8, 2);
select torny_rls.as_user(torny_rls.active_id());
select throws_ok(
  $$ update public.games set hcp_allowance_pct = 90 where id = torny_rls.ko_ball(1, 1) $$,
  'P0001', 'knockout_allowance_locked', 'D12: the organiser cannot change the share in one ball');
update public.games set hcp_allowance_pct = hcp_allowance_pct, name = 'Ny dag' where id = torny_rls.ko_ball(1, 1);
update public.games set hcp_allowance_pct = 90 where id = torny_rls.ko_ball(2, 1);
select torny_rls.as_service();
select is((select name from public.games where id = torny_rls.ko_ball(1, 1)), 'Ny dag',
  'D13: but can save the rest of the ball with the share as it was');
select is((select hcp_allowance_pct::int from public.games where id = torny_rls.ko_ball(2, 1)), 90,
  'D14: and change it in a game outside a knockout');
select throws_ok(
  $$ update public.games set hcp_allowance_pct = 90 where id = torny_rls.ko_ball(1, 2) $$,
  'P0001', 'knockout_allowance_locked', 'D15: the same goes for everybody');

-- The setup of a linked ball stands. Every kind of change, by the one who made it.
select torny_rls.as_user(torny_rls.active_id());
select throws_ok(
  $$ update public.games set mode_config = jsonb_set(mode_config, '{tie}', '"fewest_strokes"') where id = torny_rls.ko_ball(1, 1) $$,
  'P0001', 'knockout_setup_locked', 'D16: the organiser cannot change the rule for a halved match in one ball');
select throws_ok(
  $$ update public.games set mode_config = mode_config - 'bracket' where id = torny_rls.ko_ball(1, 1) $$,
  'P0001', 'knockout_setup_locked', 'D17: nor take the ball out of the knockout');
select throws_ok(
  $$ update public.games set mode_config = mode_config || '{"awarded":[{"match":"sf1","seat":1}]}' where id = torny_rls.ko_ball(1, 1) $$,
  'P0001', 'knockout_setup_locked', 'D18: nor write a decision');
select throws_ok(
  $$ update public.games set game_mode = 'skins' where id = torny_rls.ko_ball(1, 1) $$,
  'P0001', 'knockout_setup_locked', 'D19: nor change the format');
select torny_rls.as_user(torny_rls.admin_id());
select throws_ok(
  $$ update public.games set mode_config = jsonb_set(mode_config, '{tie}', '"fewest_strokes"') where id = torny_rls.ko_ball(1, 1) $$,
  'P0001', 'knockout_setup_locked', 'D20: a global admin meets the same rule');

select torny_rls.as_user(torny_rls.active_id());
update public.games set game_mode = 'mini_cup', mode_config = torny_rls.ko_config(8, 1, 1), scheduled_tee_off_at = '2027-05-02 09:00+00'
 where id = torny_rls.ko_ball(1, 1);
update public.games set mode_config = jsonb_set(mode_config, '{tie}', '"fewest_strokes"') where id = torny_rls.ko_ball(2, 1);
select torny_rls.as_service();
select is((select scheduled_tee_off_at from public.games where id = torny_rls.ko_ball(1, 1)), '2027-05-02 09:00+00'::timestamptz,
  'D21: the same setup sent once more goes through, so the tee time can move');
select is((select mode_config ->> 'tie' from public.games where id = torny_rls.ko_ball(2, 1)), 'fewest_strokes',
  'D22: a game outside a knockout changes as before');

-- The organiser runs a linked ball like any other round.
select torny_rls.as_user(torny_rls.active_id());
update public.games set status = 'active', started_at = now() where id = torny_rls.ko_ball(1, 1);
select torny_rls.as_user(torny_rls.ko_user(1));
insert into public.scores (game_id, user_id, hole_number, strokes, entered_by, client_updated_at)
  values (torny_rls.ko_ball(1, 1), torny_rls.ko_user(1), 1, 4, torny_rls.ko_user(1), now());
select torny_rls.as_server();
select is(public.award_knockout_match(torny_rls.ko_ball(1, 1), 'sf1', 2) -> 'awarded', '[{"match":"sf1","seat":2}]',
  'D23: the server stores a decision in a ball that is being played');
select torny_rls.as_user(torny_rls.active_id());
update public.games set status = 'finished', ended_at = now() where id = torny_rls.ko_ball(1, 1);
delete from public.games where id = torny_rls.ko_ball(1, 2);
select torny_rls.as_service();
select results_eq(
  $$ select g.id, g.status::text, (select count(*)::int from public.scores s where s.game_id = g.id)
       from public.games g where g.id = any(torny_rls.ko_games(1, 2)) $$,
  $$ values (torny_rls.ko_ball(1, 1), 'finished', 1) $$,
  'D24: the organiser starts, finishes and deletes a ball, and its players score');

-- ── E. The name, and the rows ────────────────────────────────────────────────
select throws_ok(
  $$ update public.knockouts set name = 'Kuk' where id = torny_rls.ko_id() $$, 'P0001', 'blocked_word',
  'E4: a rename meets the same rule');

delete from public.knockouts where id = torny_rls.ko_id();
delete from public.games where id = any(torny_rls.ko_games(1, 4) || torny_rls.ko_games(2, 4));
select torny_rls.ko_until(2, p_for => 'top_four');
delete from public.games where id = torny_rls.ko_ball(1, 1);
select is(
  (select count(*)::int from public.knockout_balls where knockout_id = torny_rls.ko_id()), 1,
  'E5: a deleted game takes its link with it, and the other ball stays');
select throws_ok(
  $$ update public.knockout_balls set places = array[torny_rls.ko_user(1)] where knockout_id = torny_rls.ko_id() $$,
  '23514', null, 'E6: a locked order has four places');

-- ── F. One ball per round ────────────────────────────────────────────────────
-- Round 1 is linked and planned: player 1–4 in ball A, 5–8 in ball B. The one who
-- made the knockout changes the players, as the edit page and an invitation do.
delete from public.knockouts where id = torny_rls.ko_id();
delete from public.games where id = any(torny_rls.ko_games(1, 4) || torny_rls.ko_games(2, 4));
select torny_rls.ko_until(1);
select public.link_knockout_round(torny_rls.ko_id(), 1, torny_rls.ko_games(1, 2), torny_rls.ko_row(8, 'all'), null);

-- The organiser's friends, so all of them can be added.
insert into public.friendships (requester_id, addressee_id, status)
select torny_rls.active_id(), torny_rls.ko_user(n), 'accepted' from generate_series(1, 16) n;

-- A change of player, signed in as the organiser: one row out, one row in.
create or replace function torny_rls.ko_swap(p_ball int, p_seat int, p_user int) returns void
  language sql as $$
  delete from public.game_players where game_id = torny_rls.ko_ball(1, p_ball) and team_number = p_seat;
  insert into public.game_players (game_id, user_id, team_number, flight_number)
    values (torny_rls.ko_ball(1, p_ball), torny_rls.ko_user(p_user), p_seat, 1);
$$;

-- Runs one change as the organiser and answers with the error word or 'accepted'.
-- `p_before` runs first, as the service role. Everything is rolled back. 'accepted'
-- means that the last statement in each of them reached at least one row.
create or replace function torny_rls.ko_seat(p_change text, p_before text default null) returns text
  language plpgsql as $$
  declare
    v_rows int;
  begin
    begin
      if p_before is not null then
        execute p_before;
        get diagnostics v_rows = row_count;
        if v_rows = 0 then raise exception 'no row before'; end if;
      end if;
      perform torny_rls.as_user(torny_rls.active_id());
      execute p_change;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then raise exception 'no row changed'; end if;
      raise exception 'accepted';
    exception when others then
      return sqlerrm;
    end;
  end;
$$;

select is(torny_rls.ko_seat(
  $$ select torny_rls.ko_swap(2, 1, 1) $$),
  'knockout_player_twice', 'F1: a player in ball A does not take a seat in ball B');
select is(torny_rls.ko_seat(
  $$ insert into public.game_players (game_id, user_id) values (torny_rls.ko_ball(1, 2), torny_rls.ko_user(1)) $$),
  'knockout_player_twice', 'F2: nor is invited to it');
select is(torny_rls.ko_seat(
  $$ select torny_rls.ko_swap(2, 1, 9) $$),
  'accepted', 'F3: a player from outside the knockout takes the seat');
select is(torny_rls.ko_seat(
  $$ select torny_rls.ko_swap(2, 1, 1) $$,
  $$ delete from public.game_players where game_id = torny_rls.ko_ball(1, 1) and team_number = 1 $$),
  'accepted', 'F4: so does one who is out of ball A');
select is(torny_rls.ko_seat(
  $$ select torny_rls.ko_swap(2, 1, 1) $$,
  $$ update public.game_players set withdrawn_at = now() where game_id = torny_rls.ko_ball(1, 1) and team_number = 1 $$),
  'accepted', 'F5: also when the row in ball A stands as withdrawn');
select is(torny_rls.ko_seat(
  $$ update public.game_players set withdrawn_at = null where game_id = torny_rls.ko_ball(1, 1) and user_id = torny_rls.ko_user(1) $$,
  $$ update public.game_players set withdrawn_at = now() where game_id = torny_rls.ko_ball(1, 1) and team_number = 1 $$),
  'accepted', 'F6: who withdrew can come back');
select is(torny_rls.ko_seat(
  $$ update public.game_players set withdrawn_at = null where game_id = torny_rls.ko_ball(1, 1) and user_id = torny_rls.ko_user(1) $$,
  $$ update public.game_players set withdrawn_at = now() where game_id = torny_rls.ko_ball(1, 1) and team_number = 1;
     update public.game_players set user_id = torny_rls.ko_user(1) where game_id = torny_rls.ko_ball(1, 2) and team_number = 1 $$),
  'knockout_player_twice', 'F7: but not after taking a seat in ball B');
select is(torny_rls.ko_seat(
  $$ update public.game_players set withdrawn_at = now() where game_id = torny_rls.ko_ball(1, 1) and team_number = 1 $$),
  'accepted', 'F8: withdrawing is always possible');
select is(torny_rls.ko_seat(
  $$ insert into public.game_players (game_id, user_id, team_number, flight_number)
       values (torny_rls.ko_ball(1, 1), torny_rls.ko_user(1), 1, 1)
     on conflict (game_id, user_id) do update set team_number = excluded.team_number $$,
  $$ update public.game_players set withdrawn_at = now() where game_id = torny_rls.ko_ball(1, 1) and team_number = 1;
     update public.game_players set user_id = torny_rls.ko_user(1) where game_id = torny_rls.ko_ball(1, 2) and team_number = 1 $$),
  'accepted', 'F9: saving a withdrawn row again does not bring the player back');
select is(torny_rls.ko_seat(
  $$ select 1 $$,
  $$ update public.game_players set game_id = torny_rls.ko_ball(1, 2) where game_id = torny_rls.ko_ball(1, 1) and team_number = 1 $$),
  'accepted', 'F10: a row that moves from ball A to ball B is in one ball all the way');

select is(torny_rls.ko_seat(
  $$ select 1 $$,
  $$ update public.game_players set user_id = torny_rls.ko_user(1) where game_id = torny_rls.ko_ball(1, 2) and team_number = 1 $$),
  'knockout_player_twice', 'F15: the server''s own writes meet the same rule');

-- Once ball A has started, who withdraws keeps the place there, as in the order (C24, C27).
select is(torny_rls.ko_seat(
  $$ select torny_rls.ko_swap(2, 1, 1) $$,
  $$ update public.games set status = 'active', started_at = now() - interval '1 hour' where id = torny_rls.ko_ball(1, 1);
     update public.game_players set withdrawn_at = now() where game_id = torny_rls.ko_ball(1, 1) and team_number = 1 $$),
  'knockout_player_twice', 'F16: who withdrew from ball A during the round does not take a seat in ball B');
select is(torny_rls.ko_seat(
  $$ select torny_rls.ko_swap(2, 1, 1) $$,
  $$ update public.games set status = 'active', started_at = now() - interval '1 hour' where id = torny_rls.ko_ball(1, 1);
     update public.game_players set withdrawn_at = now() - interval '1 hour' where game_id = torny_rls.ko_ball(1, 1) and team_number = 1 $$),
  'knockout_player_twice', 'F17: nor who withdrew the moment it started');
select is(torny_rls.ko_seat(
  $$ select torny_rls.ko_swap(2, 1, 1) $$,
  $$ update public.games set status = 'active', started_at = now() - interval '1 hour' where id = torny_rls.ko_ball(1, 1);
     update public.game_players set withdrawn_at = now() - interval '2 hours' where game_id = torny_rls.ko_ball(1, 1) and team_number = 1 $$),
  'accepted', 'F18: who withdrew before the start does');
select is(torny_rls.ko_seat(
  $$ update public.game_players set withdrawn_at = null where game_id = torny_rls.ko_ball(1, 1) and user_id = torny_rls.ko_user(1) and withdrawn_at is not null $$,
  $$ update public.games set status = 'active', started_at = now() - interval '1 hour' where id = torny_rls.ko_ball(1, 1);
     update public.game_players set withdrawn_at = now() where game_id = torny_rls.ko_ball(1, 1) and team_number = 1 $$),
  'accepted', 'F19: who withdrew during the round comes back to the same ball');

-- Another round, and another knockout, are no obstacle.
select is(torny_rls.ko_seat(
  $$ select torny_rls.ko_swap(3, 1, 1) $$,
  $$ insert into public.knockouts (id, name, created_by, size, tie, draw, round2_for)
       values ('00000000-0000-4000-a000-000000289002', 'KO other', torny_rls.active_id(), 8, 'last_hole_won', 'random', 'all');
     insert into public.knockout_balls (knockout_id, round_no, ball_no, game_id)
       values ('00000000-0000-4000-a000-000000289002', 1, 1, torny_rls.ko_ball(1, 3)) $$),
  'accepted', 'F11: a player can be in two knockouts');
select is(torny_rls.ko_seat(
  $$ select torny_rls.ko_swap(3, 1, 3) $$,
  $$ insert into public.knockout_balls (knockout_id, round_no, ball_no, game_id) values (torny_rls.ko_id(), 2, 1, torny_rls.ko_ball(1, 3)) $$),
  'accepted', 'F12: and in one ball in each round');

-- ── G. A linked ball stands alone ────────────────────────────────────────────
-- It does not repeat, and is in no cup and no league. The organiser manages
-- these cups, so the refusal comes from the rule for linked balls.
insert into public.tournaments (id, name, team_1_name, team_2_name, created_by)
  values ('00000000-0000-4000-a000-0000002890c1', 'Cup 0289', 'A', 'B', torny_rls.active_id()),
         ('00000000-0000-4000-a000-0000002890c2', 'Other cup 0289', 'A', 'B', torny_rls.active_id());
insert into public.leagues (id, name, season_start, season_end, standings_model, course_scope, created_by)
  values ('00000000-0000-4000-a000-0000002890a1', 'League 0289', '2026-01-01', '2026-12-31', 'total', 'multi_course', torny_rls.active_id());
insert into public.league_rounds (id, league_id, sequence, label, opens_at, closes_at, original_closes_at)
  values ('00000000-0000-4000-a000-0000002890b1', '00000000-0000-4000-a000-0000002890a1', 1, 'Runde 1',
          now() - interval '1 day', now() + interval '7 days', now() + interval '7 days'),
         ('00000000-0000-4000-a000-0000002890b2', '00000000-0000-4000-a000-0000002890a1', 2, 'Runde 2',
          now() - interval '1 day', now() + interval '7 days', now() + interval '7 days');
update public.games set tournament_id = '00000000-0000-4000-a000-0000002890c1' where id = torny_rls.ko_ball(1, 4);

create or replace function torny_rls.ko_set(p_set text) returns text
  language sql immutable as $$ select 'update public.games set ' || p_set || ' where id = torny_rls.ko_ball(1, 1)' $$;

select is(torny_rls.ko_seat(torny_rls.ko_set('repeat_weekly = true')),
  'knockout_setup_locked', 'G1: the organiser cannot repeat a ball every week');
select is(torny_rls.ko_seat(torny_rls.ko_set($$ tournament_id = '00000000-0000-4000-a000-0000002890c1' $$)),
  'knockout_setup_locked', 'G2: nor put it in a cup');
select is(torny_rls.ko_seat(
  torny_rls.ko_set('source_game_id = torny_rls.ko_ball(1, 4)'),
  torny_rls.ko_set($$ tournament_id = '00000000-0000-4000-a000-0000002890c1' $$)),
  'knockout_setup_locked', 'G3: nor derive it from another game');
-- Two rules refuse this. G4 meets the one for leagues, G5 the one for linked balls.
select ok(torny_rls.ko_seat(torny_rls.ko_set($$ league_round_id = '00000000-0000-4000-a000-0000002890b1' $$))
    like 'league_round_id is set by the server%', 'G4: nor put it in a league');
select is(torny_rls.ko_seat(
  'select torny_rls.as_user(torny_rls.admin_id());' || torny_rls.ko_set($$ league_round_id = '00000000-0000-4000-a000-0000002890b1' $$)),
  'knockout_setup_locked', 'G5: a global admin meets the same rule');
select is(torny_rls.ko_seat(torny_rls.ko_set(
    'repeat_weekly = repeat_weekly, tournament_id = tournament_id, source_game_id = source_game_id, league_round_id = league_round_id')),
  'accepted', 'G6: the same values sent once more go through');
select is(torny_rls.ko_seat(
  torny_rls.ko_set('league_round_id = null, tournament_id = tournament_id, source_game_id = source_game_id'),
  torny_rls.ko_set($$ tournament_id = '00000000-0000-4000-a000-0000002890c1', source_game_id = torny_rls.ko_ball(1, 4),
                      league_round_id = '00000000-0000-4000-a000-0000002890b1' $$)),
  'accepted', 'G7: the organiser takes away the league, with the cup and the source as they were');
select is(torny_rls.ko_seat(
  torny_rls.ko_set('league_round_id = league_round_id, tournament_id = null, source_game_id = null'),
  torny_rls.ko_set($$ tournament_id = '00000000-0000-4000-a000-0000002890c1', source_game_id = torny_rls.ko_ball(1, 4),
                      league_round_id = '00000000-0000-4000-a000-0000002890b1' $$)),
  'accepted', 'G13: and the other way round');
select is(torny_rls.ko_seat('select 1', torny_rls.ko_set('repeat_weekly = true')),
  'accepted', 'G8: the service role sets the repeat as well');
select is(torny_rls.ko_seat(
  torny_rls.ko_set('repeat_weekly = false'), torny_rls.ko_set('repeat_weekly = true')),
  'accepted', 'G9: the organiser can turn the repeat off');
select is(torny_rls.ko_seat(
  $$ delete from public.tournaments where id = '00000000-0000-4000-a000-0000002890c1';
     select 1 from public.games where id = torny_rls.ko_ball(1, 1) and tournament_id is null $$,
  torny_rls.ko_set($$ tournament_id = '00000000-0000-4000-a000-0000002890c1' $$)),
  'accepted', 'G10: a cup that is deleted lets go of the ball');
select is(torny_rls.ko_seat(
  $$ select torny_rls.as_user(torny_rls.admin_id());
     delete from public.leagues where id = '00000000-0000-4000-a000-0000002890a1';
     select 1 from public.games where id = torny_rls.ko_ball(1, 1) and league_round_id is null $$,
  torny_rls.ko_set($$ league_round_id = '00000000-0000-4000-a000-0000002890b1' $$)),
  'accepted', 'G20: so does a league, deleted by a global admin');
-- A link that is there is not exchanged for another either.
select is(torny_rls.ko_seat(
  torny_rls.ko_set($$ tournament_id = '00000000-0000-4000-a000-0000002890c2' $$),
  torny_rls.ko_set($$ tournament_id = '00000000-0000-4000-a000-0000002890c1' $$)),
  'knockout_setup_locked', 'G21: one cup is not changed to another');
select is(torny_rls.ko_seat(
  torny_rls.ko_set('source_game_id = torny_rls.ko_ball(1, 3)'),
  $$ update public.games set tournament_id = '00000000-0000-4000-a000-0000002890c1' where id = torny_rls.ko_ball(1, 3); $$
  || torny_rls.ko_set($$ tournament_id = '00000000-0000-4000-a000-0000002890c1', source_game_id = torny_rls.ko_ball(1, 4) $$)),
  'knockout_setup_locked', 'G22: nor one source to another');
select is(torny_rls.ko_seat(
  'select torny_rls.as_user(torny_rls.admin_id());' || torny_rls.ko_set($$ league_round_id = '00000000-0000-4000-a000-0000002890b2' $$),
  torny_rls.ko_set($$ league_round_id = '00000000-0000-4000-a000-0000002890b1' $$)),
  'knockout_setup_locked', 'G23: nor one round in a league to another');
select is(torny_rls.ko_seat(
  $$ update public.games set repeat_weekly = true where id = torny_rls.ko_ball(1, 3) $$),
  'accepted', 'G11: a game outside a knockout repeats as before');
select is(torny_rls.ko_seat(
  $$ update public.games set tournament_id = '00000000-0000-4000-a000-0000002890c1' where id = torny_rls.ko_ball(1, 3) $$),
  'accepted', 'G12: and joins a cup as before');

-- The start time of a ball belongs to its setup from the moment it is set.
select is(torny_rls.ko_seat(torny_rls.ko_set($$ status = 'active', started_at = now() $$)),
  'accepted', 'G14: the organiser starts the ball');
select is(torny_rls.ko_seat(
  torny_rls.ko_set($$ started_at = now() $$),
  torny_rls.ko_set($$ status = 'active', started_at = now() - interval '1 hour' $$)),
  'knockout_setup_locked', 'G15: the start time stands from then on');
select is(torny_rls.ko_seat(
  torny_rls.ko_set('started_at = null'),
  torny_rls.ko_set($$ status = 'active', started_at = now() - interval '1 hour' $$)),
  'knockout_setup_locked', 'G16: and is not taken away');
select is(torny_rls.ko_seat(
  'select torny_rls.as_user(torny_rls.admin_id());' || torny_rls.ko_set('started_at = now()'),
  torny_rls.ko_set($$ status = 'active', started_at = now() - interval '1 hour' $$)),
  'knockout_setup_locked', 'G24: a global admin meets the same rule');
select is(torny_rls.ko_seat(
  torny_rls.ko_set('started_at = started_at, tournament_id = null'),
  torny_rls.ko_set($$ status = 'active', started_at = now() - interval '1 hour',
                      tournament_id = '00000000-0000-4000-a000-0000002890c1' $$)),
  'accepted', 'G17: the same start time sent once more goes through');
select is(torny_rls.ko_seat('select 1',
  torny_rls.ko_set($$ status = 'active', started_at = now() - interval '1 hour' $$) || ';' || torny_rls.ko_set('started_at = now()')),
  'accepted', 'G18: the service role can set it again');
select is(torny_rls.ko_seat(
  $$ update public.games set started_at = now() where id = torny_rls.ko_ball(1, 3) $$,
  $$ update public.games set status = 'active', started_at = now() - interval '1 hour' where id = torny_rls.ko_ball(1, 3) $$),
  'accepted', 'G19: a game outside a knockout is as before');

-- A game outside a knockout: no row in `knockouts` is locked, and the game only by the
-- foreign key. seed_active_game() is another format.
insert into public.game_players (game_id, user_id) values (torny_rls.game_id(), torny_rls.ko_user(1));
select is(
  (select array_agg(distinct m) from extensions.pgrowlocks('public.games') l
     join public.games g on g.ctid = l.locked_row, unnest(l.modes) m where g.id = torny_rls.game_id()),
  array['For Key Share'], 'F13: a player joins another format as before, without a lock on the game');

-- A deleted account leaves a planned ball, and keeps its row in one that has started.
update public.games set status = 'active', started_at = now() - interval '1 hour' where id = torny_rls.ko_ball(1, 2);
select public.anonymize_user(torny_rls.ko_user(1));
select public.anonymize_user(torny_rls.ko_user(5));
select public.anonymize_user(torny_rls.ko_user(6));
select results_eq(
  $$ select b.ball_no::int, count(*) filter (where gp.withdrawn_at is null)::int, count(*) filter (where gp.withdrawn_at is not null)::int
       from public.knockout_balls b join public.game_players gp on gp.game_id = b.game_id
      where b.knockout_id = torny_rls.ko_id() group by 1 order by 1 $$,
  $$ values (1, 3, 0), (2, 2, 2) $$,
  'F14: accounts in a knockout can be deleted, also two in the same round');

select * from finish();
rollback;
