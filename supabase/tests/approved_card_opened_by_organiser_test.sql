-- supabase/tests/approved_card_opened_by_organiser_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Trigger test for migration 0287: once a card is approved, only the one who
-- made the round, or an administrator, opens it again. The player and the others
-- in the group cannot change the delivery, the approval or the reason on it. And
-- the server's rejection of a card the team shares (reject_shared_card) takes the
-- card as it is when the write happens.
--
-- The rig's round is made by admin_id. It is handed to outsider_id here, who is
-- NOT an administrator and does not play, so the organiser and the administrator
-- are tried apart. outsider_id gets no seat: «game_players creator update» is
-- what lets an organiser in.
--
-- Run via:  supabase test db
-- See supabase/tests/README.md (same rig as #440).
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(40);

\ir fixtures/rls_helpers.psql

-- ── Probes (ac_ = approved card) ─────────────────────────────────────────────
create or replace function torny_rls.ac_sim_league() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-028700000101'::uuid $$;
create or replace function torny_rls.ac_sim_round()  returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-028700000102'::uuid $$;
create or replace function torny_rls.ac_sim_game()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-028700000103'::uuid $$;

-- What sending back and opening write. FALSE when the write was refused or hit
-- no row: every caller below passes RLS, so a FALSE is the guard, except where
-- the test says so.
create or replace function torny_rls.ac_open(p_target uuid, p_reason text, p_game uuid default torny_rls.game_id())
  returns boolean language plpgsql as $$
  declare v_rows int;
  begin
    update public.game_players
       set submitted_at = null, approved_at = null, approved_by_user_id = null, rejection_reason = p_reason
     where game_id = p_game and user_id = p_target;
    get diagnostics v_rows = row_count;
    return v_rows > 0;
  exception when insufficient_privilege then return false;
  end;
  $$;

-- The same question without leaving a trace: a write that got through is undone,
-- so every probe meets the same card.
create or replace function torny_rls.ac_can(p_target uuid, p_assignment text)
  returns boolean language plpgsql as $$
  declare v_rows int;
  begin
    execute format('update public.game_players set %s where game_id = %L and user_id = %L',
                   p_assignment, torny_rls.game_id(), p_target);
    get diagnostics v_rows = row_count;
    raise exception 'undo' using errcode = 'P0U0U';
  exception
    when insufficient_privilege then return false;
    when sqlstate 'P0U0U' then return v_rows > 0;
  end;
  $$;
create or replace function torny_rls.ac_opened(p_reason text) returns text language sql immutable as $$
  select format('submitted_at = null, approved_at = null, approved_by_user_id = null, rejection_reason = %L', p_reason);
$$;

-- security definer: reads past RLS.
create or replace function torny_rls.ac_state(p_target uuid, p_game uuid default torny_rls.game_id())
  returns text language sql security definer set search_path = '' as $$
    select case when gp.approved_at is not null then 'approved'
                when gp.submitted_at is not null then 'waits'
                else 'open' end || coalesce(': ' || gp.rejection_reason, '')
      from public.game_players gp where gp.game_id = p_game and gp.user_id = p_target;
$$;

-- Every card of the round as the service role: delivered by the player and
-- approved, or delivered only.
create or replace function torny_rls.ac_deliver(p_target uuid, p_approved boolean)
  returns void language sql as $$
    update public.game_players
       set submitted_at = now(), submitted_by_user_id = p_target, rejection_reason = null,
           approved_at = case when p_approved then now() end,
           approved_by_user_id = case when p_approved then torny_rls.submitted_id() end
     where game_id = torny_rls.game_id() and user_id = p_target;
$$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

select torny_rls.as_service();
select torny_rls.seed_active_game();
update public.games set created_by = torny_rls.outsider_id() where id = torny_rls.game_id();
select torny_rls.ac_deliver(torny_rls.active_id(), true);
select torny_rls.ac_deliver(torny_rls.flightmate_id(), false);

-- ── An approved card, and someone in the group ───────────────────────────────
select torny_rls.as_user(torny_rls.flightmate_id());

select is(torny_rls.ac_can(torny_rls.active_id(), torny_rls.ac_opened('feil på hull 3')), false,
  'someone in the group CANNOT send back an approved card');
select is(torny_rls.ac_can(torny_rls.active_id(), 'approved_at = null, approved_by_user_id = null'), false,
  'someone in the group CANNOT take the approval away');
select is(torny_rls.ac_can(torny_rls.active_id(), 'approved_at = approved_at + interval ''1 minute'''), false,
  'someone in the group CANNOT approve it once more');
select is(torny_rls.ac_can(torny_rls.active_id(), 'submitted_at = submitted_at + interval ''1 minute'''), false,
  'someone in the group CANNOT change the delivery');
select is(torny_rls.ac_can(torny_rls.active_id(), 'rejection_reason = ''feil på hull 3'''), false,
  'someone in the group CANNOT write a reason on it');

-- ── An approved card, and the player ─────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());

select is(torny_rls.ac_can(torny_rls.active_id(), torny_rls.ac_opened(null)), false,
  'the player CANNOT open their own approved card');
select is(torny_rls.ac_can(torny_rls.active_id(), 'submitted_at = submitted_at + interval ''1 minute'''), false,
  'the player CANNOT change the delivery of their own approved card');
select is(torny_rls.ac_can(torny_rls.active_id(), 'accepted_at = now()'), true,
  'the other columns keep their own rules');

select torny_rls.as_service();
select is(torny_rls.ac_state(torny_rls.active_id()), 'approved',
  'the card is approved after all of it');

-- ── A card that waits ────────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.ac_open(torny_rls.flightmate_id(), 'feil på hull 3'), true,
  'someone in the group CAN send back a card that waits');
select torny_rls.as_service();
select is(torny_rls.ac_state(torny_rls.flightmate_id()), 'open: feil på hull 3',
  'the card is open, with the reason');

select torny_rls.ac_deliver(torny_rls.flightmate_id(), false);
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.ac_can(torny_rls.flightmate_id(), 'approved_at = now(), rejection_reason = null'), true,
  'someone in the group CAN approve a card that waits');

-- ── The one who made the round, and an administrator ─────────────────────────
select torny_rls.as_user(torny_rls.outsider_id());
select is(torny_rls.ac_open(torny_rls.active_id(), null), true,
  'the organiser CAN open an approved card');
select torny_rls.as_service();
select is(torny_rls.ac_state(torny_rls.active_id()), 'open', 'the card is open again');

select torny_rls.ac_deliver(torny_rls.active_id(), true);
select torny_rls.as_user(torny_rls.admin_id());
select is(torny_rls.ac_open(torny_rls.active_id(), null), true,
  'an administrator CAN open an approved card in a round somebody else made');

-- An organiser who plays opens their own approved card (0159).
select torny_rls.as_service();
update public.games set created_by = torny_rls.active_id() where id = torny_rls.game_id();
select torny_rls.ac_deliver(torny_rls.active_id(), true);
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.ac_open(torny_rls.active_id(), null), true,
  'an organiser who plays CAN open their own approved card');

-- ── One card for the whole team: the server opens every row at once ──────────
select torny_rls.as_service();
update public.games set created_by = torny_rls.outsider_id(), game_mode = 'texas_scramble' where id = torny_rls.game_id();
select torny_rls.ac_deliver(torny_rls.active_id(), true);
select torny_rls.ac_deliver(torny_rls.flightmate_id(), false);
select set_config('role', 'service_role', true);
select lives_ok(
  $$ update public.game_players
        set submitted_at = null, approved_at = null, approved_by_user_id = null, rejection_reason = 'feil på hull 3'
      where game_id = torny_rls.game_id() and user_id in (torny_rls.active_id(), torny_rls.flightmate_id()) $$,
  'the server CAN open the card of the whole team, approved rows included');
select torny_rls.as_service();
select is(
  torny_rls.ac_state(torny_rls.active_id()) || ', ' || torny_rls.ac_state(torny_rls.flightmate_id()),
  'open: feil på hull 3, open: feil på hull 3', 'both rows are open');

-- ── The server's rejection of that card: reject_shared_card ──────────────────
-- What the rejection gives back, in the order of the rig's ids.
create or replace function torny_rls.ac_reject(p_target uuid) returns text language sql as $$
  select coalesce(string_agg(case r.user_id when torny_rls.active_id() then 'active'
                                            when torny_rls.flightmate_id() then 'mate' else 'someone else' end,
                             ', ' order by r.user_id), 'nobody')
    from public.reject_shared_card(torny_rls.game_id(), p_target,
           array[torny_rls.active_id(), torny_rls.flightmate_id()], 'feil på hull 3') r;
$$;
create or replace function torny_rls.ac_both() returns text language sql as $$
  select torny_rls.ac_state(torny_rls.active_id()) || ', ' || torny_rls.ac_state(torny_rls.flightmate_id());
$$;
grant execute on all functions in schema torny_rls to service_role;

select torny_rls.ac_deliver(torny_rls.active_id(), false);
select torny_rls.ac_deliver(torny_rls.flightmate_id(), true);
select set_config('role', 'service_role', true);
select is(torny_rls.ac_reject(torny_rls.active_id()), 'active, mate',
  'the card waits: the whole team is opened, a teammate''s approved card too');
select is(torny_rls.ac_both(), 'open: feil på hull 3, open: feil på hull 3',
  'both rows are open, with the reason');
select throws_ok($$ select torny_rls.ac_reject(torny_rls.active_id()) $$, 'P0001', 'card_open',
  'a card that is open already: an error, not an empty answer');

select torny_rls.as_service();
select torny_rls.ac_deliver(torny_rls.active_id(), true);
select torny_rls.ac_deliver(torny_rls.flightmate_id(), false);
select set_config('role', 'service_role', true);
select throws_ok($$ select torny_rls.ac_reject(torny_rls.active_id()) $$, 'P0001', 'card_approved',
  'the card is approved: an error');
select is(torny_rls.ac_both(), 'approved, waits', 'both rows are as they were');

select torny_rls.as_service();
select torny_rls.ac_deliver(torny_rls.active_id(), false);
update public.games set status = 'finished', ended_at = now() where id = torny_rls.game_id();
select set_config('role', 'service_role', true);
select throws_ok($$ select torny_rls.ac_reject(torny_rls.active_id()) $$, 'P0001', 'game_not_active',
  'the round is over: an error');
select is(torny_rls.ac_both(), 'waits, waits', 'both rows are as they were when the round is over');

select torny_rls.as_service();
update public.games set status = 'active', ended_at = null where id = torny_rls.game_id();
select set_config('role', 'service_role', true);
select throws_ok(
  $$ select * from public.reject_shared_card(torny_rls.game_id(), torny_rls.active_id(), array[torny_rls.flightmate_id()], 'x') $$,
  'P0001', 'card_not_found', 'the card that is sent back must be among the team''s');
select is(
  (select string_agg(r.user_id::text, ',') from public.reject_shared_card(
     torny_rls.game_id(), torny_rls.active_id(), array[torny_rls.active_id()], 'bare mitt') r),
  torny_rls.active_id()::text, 'only the cards named are opened');
select is(torny_rls.ac_both(), 'open: bare mitt, waits', 'the row that was not named waits still');

-- A teammate who has not delivered has nothing to open, and gets no reason. At
-- this point active_id's card is open and flightmate_id's waits.
select is(
  (select string_agg(r.user_id::text, ',') from public.reject_shared_card(torny_rls.game_id(),
     torny_rls.flightmate_id(), array[torny_rls.active_id(), torny_rls.flightmate_id()], 'feil på hull 9') r),
  torny_rls.flightmate_id()::text, 'a teammate''s undelivered card is not among those opened');
select is(torny_rls.ac_both(), 'open: bare mitt, open: feil på hull 9', 'and it is as it was');
select torny_rls.as_service();
select torny_rls.ac_deliver(torny_rls.flightmate_id(), false);

-- One session cannot try two writers at once, so the two locks are read from the
-- source: the round is held against a finish, and the cards against an approval.
select ok(
  prosrc ~ ('\n\s*perform 1 from public\.games g\s+where [^;]*\n\s*for share;'
    '.*\n\s*perform 1 from public\.game_players gp\s+where [^;]*any \(p_user_ids\)[^;]*\n\s*for update;'
    '.*into v_card.*update public\.game_players'),
  'the round and the cards are locked before they are read')
  from pg_proc where oid = 'public.reject_shared_card(uuid, uuid, uuid[], text)'::regprocedure;

-- ── Nobody but the server calls it ───────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
select throws_ok(
  $$ select * from public.reject_shared_card(torny_rls.game_id(), torny_rls.flightmate_id(), array[torny_rls.flightmate_id()], 'x') $$,
  '42501', null, 'a signed-in player in the round CANNOT call it');
select torny_rls.as_user(torny_rls.outsider_id());
select throws_ok(
  $$ select * from public.reject_shared_card(torny_rls.game_id(), torny_rls.flightmate_id(), array[torny_rls.flightmate_id()], 'x') $$,
  '42501', null, 'the organiser CANNOT call it either');
select set_config('role', 'anon', true);
select set_config('request.jwt.claims', null, true);
select throws_ok(
  $$ select * from public.reject_shared_card(torny_rls.game_id(), torny_rls.flightmate_id(), array[torny_rls.flightmate_id()], 'x') $$,
  '42501', null, 'someone who is not signed in CANNOT call it');
select torny_rls.as_service();
select is(torny_rls.ac_both(), 'open: bare mitt, waits', 'and the rows are as they were');

-- ── A simulator league: the marker answers through the server ────────────────
insert into public.leagues
  (id, name, season_start, season_end, standings_model, course_scope, course_id, tee_box_id, status, created_by, is_simulator)
  values (torny_rls.ac_sim_league(), 'AC Sim', current_date, current_date + 90, 'total', 'single_course_single_tee',
          torny_rls.course_id(), torny_rls.tee_box_id(), 'active', torny_rls.admin_id(), true);
insert into public.league_players (league_id, user_id, accepted_at) values
  (torny_rls.ac_sim_league(), torny_rls.active_id(), now()),
  (torny_rls.ac_sim_league(), torny_rls.flightmate_id(), now());
insert into public.league_rounds
  (id, league_id, sequence, label, course_id, tee_box_id, opens_at, closes_at, original_closes_at)
  values (torny_rls.ac_sim_round(), torny_rls.ac_sim_league(), 1, 'Runde 1', torny_rls.course_id(), torny_rls.tee_box_id(),
          now() - interval '1 day', now() + interval '6 days', now() + interval '6 days');
insert into public.games
  (id, name, course_id, tee_box_id, status, game_mode, created_by, started_at, league_round_id, require_peer_approval)
  values (torny_rls.ac_sim_game(), 'AC Sim – Runde', torny_rls.course_id(), torny_rls.tee_box_id(), 'active',
          'solo_strokeplay', torny_rls.active_id(), now(), torny_rls.ac_sim_round(), true);
insert into public.game_players (game_id, user_id, submitted_at) values
  (torny_rls.ac_sim_game(), torny_rls.active_id(), now()),
  (torny_rls.ac_sim_game(), torny_rls.flightmate_id(), now());
select set_config('role', 'service_role', true);
select lives_ok(
  $$ update public.game_players set approved_at = now(), approved_by_user_id = torny_rls.outsider_id()
      where game_id = torny_rls.ac_sim_game() and user_id = torny_rls.flightmate_id() $$,
  'simulator league: the server CAN approve for the marker');
select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.ac_open(torny_rls.flightmate_id(), null, torny_rls.ac_sim_game()), false,
  'simulator league: the player CANNOT open their own approved card');
select set_config('role', 'service_role', true);
select set_config('request.jwt.claims', null, true);
select lives_ok(
  $$ update public.game_players
        set submitted_at = null, approved_at = null, approved_by_user_id = null, rejection_reason = null
      where game_id = torny_rls.ac_sim_game() and user_id = torny_rls.flightmate_id() $$,
  'simulator league: the server CAN open the card');

-- ── Deleting an account with an approved card in a round under way ───────────
select torny_rls.as_service();
select torny_rls.ac_deliver(torny_rls.flightmate_id(), true);
select lives_ok(
  $$ select public.anonymize_user(torny_rls.flightmate_id()) $$,
  'the account of a player with an approved card CAN be deleted');
select is(
  (select (withdrawn_at is not null)::text || ', ' || torny_rls.ac_state(torny_rls.flightmate_id())
     from public.game_players where game_id = torny_rls.game_id() and user_id = torny_rls.flightmate_id()),
  'true, approved', 'the player is withdrawn, and the card is as it was');

select * from finish();
rollback;
