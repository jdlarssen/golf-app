-- supabase/tests/join_request_decision_rules_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Three rules for requests to join a club or a game (#3192, 0280).
--
--   1. A withdrawn or rejected request is closed. A request waits for an answer
--      once: when it is sent. The server opens it again when the person asks again.
--   2. A player who sends a request to join a game sets who, which game and the
--      message. The rest is the server's.
--   3. A team link points at a request in the same game.
--
-- They hold for every signed-in user who is not a global admin, in
-- guard_group_join_requests_self_update, guard_game_registration_requests_self_update
-- and guard_game_registration_requests_self_insert.
-- What a request is for and whom it is for: join_request_row_identity_test.sql.
--
-- would(sql) runs one write as the current user and undoes it. It answers 'ok',
-- 'no row' or the SQLSTATE and the message, so a case tells the guard's refusal
-- from the policy's.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(56);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();
select torny_rls.seed_group_join();

-- ── Who and what ────────────────────────────────────────────────────────────
-- Club: flightmate owns it, active is its admin, outsider asks to join.
-- Games: flightmate organises both. outsider, active and flightmate have asked
--   to play in the first, withdrawn in the second. submitted and the guest have
--   seats: the insert policy asks for a game the sender can see. The guest signs
--   in here only so that the insert guard can be asked about brought_by_user_id.
create or replace function torny_rls.open_game_id()  returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000a1'::uuid $$;
create or replace function torny_rls.other_game_id() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000a2'::uuid $$;
create or replace function torny_rls.guest_id()      returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000d6'::uuid $$;
create or replace function torny_rls.club_req()      returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000b0'::uuid $$;
create or replace function torny_rls.game_req()      returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000b1'::uuid $$;
create or replace function torny_rls.mate_req()      returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000b2'::uuid $$;
create or replace function torny_rls.other_req()     returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000b3'::uuid $$;
create or replace function torny_rls.own_req()       returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000b4'::uuid $$;

update public.group_join_requests set id = torny_rls.club_req()
 where group_id = torny_rls.group_id() and user_id = torny_rls.outsider_id();
insert into public.group_members (group_id, user_id, role) values
  (torny_rls.group_id(), torny_rls.active_id(), 'admin'),
  (torny_rls.group_id(), torny_rls.admin_id(),  'admin');

insert into auth.users (id, instance_id, aud, role, email) values
  (torny_rls.guest_id(), '00000000-0000-0000-0000-000000000000'::uuid,
   'authenticated', 'authenticated', 'rls-guest@example.test');
insert into public.users (id, email, name, is_guest) values
  (torny_rls.guest_id(), 'rls-guest@example.test', 'RLS Guest', true)
  on conflict (id) do update set name = excluded.name, is_guest = excluded.is_guest;

insert into public.games (id, name, game_mode, mode_config, status, registration_mode, registration_type, created_by)
values
  (torny_rls.open_game_id(),  'RLS Open Game',  'stableford', '{}'::jsonb, 'scheduled', 'manual_approval', 'solo', torny_rls.flightmate_id()),
  (torny_rls.other_game_id(), 'RLS Other Game', 'stableford', '{}'::jsonb, 'scheduled', 'manual_approval', 'solo', torny_rls.flightmate_id());
insert into public.game_players (game_id, user_id, team_number, flight_number, accepted_at)
values
  (torny_rls.other_game_id(), torny_rls.active_id(),    1, 1, now()),
  (torny_rls.other_game_id(), torny_rls.submitted_id(), 1, 1, now()),
  (torny_rls.other_game_id(), torny_rls.guest_id(),     1, 1, now()),
  (torny_rls.open_game_id(),  torny_rls.submitted_id(), 1, 1, now());
insert into public.game_registration_requests (id, game_id, user_id, status) values
  (torny_rls.game_req(),  torny_rls.open_game_id(),  torny_rls.outsider_id(),   'pending'),
  (torny_rls.mate_req(),  torny_rls.open_game_id(),  torny_rls.active_id(),     'pending'),
  (torny_rls.own_req(),   torny_rls.open_game_id(),  torny_rls.flightmate_id(), 'rejected'),
  (torny_rls.other_req(), torny_rls.other_game_id(), torny_rls.withdrawn_id(),  'pending');

create or replace function torny_rls.as_service_role() returns void language plpgsql as $$
  begin
    perform set_config('role', 'service_role', true);
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  end;
$$;

-- ── Probes ──────────────────────────────────────────────────────────────────
create or replace function torny_rls.would(p_sql text) returns text
  language plpgsql as $$
  declare v_rows int;
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
    raise exception using errcode = 'RB000', message = case when v_rows > 0 then 'ok' else 'no row' end;
  exception
    when sqlstate 'RB000' then return sqlerrm;
    when others then return sqlstate || ' ' || sqlerrm;
  end;
$$;
create or replace function torny_rls.set_club_req(p_set text) returns text language sql as $$
  select torny_rls.would(format('update public.group_join_requests set %s where id = %L', p_set, torny_rls.club_req()))
$$;
create or replace function torny_rls.set_game_req(p_set text, p_id uuid default torny_rls.game_req()) returns text language sql as $$
  select torny_rls.would(format('update public.game_registration_requests set %s where id = %L', p_set, p_id))
$$;
create or replace function torny_rls.club_closed() returns text language sql immutable as $$
  select '42501 already_decided: a closed request is not opened or decided again (public.group_join_requests)'
$$;
create or replace function torny_rls.game_closed() returns text language sql immutable as $$
  select '42501 already_decided: a closed request is not opened or decided again (public.game_registration_requests)'
$$;
create or replace function torny_rls.same_game() returns text language sql immutable as $$
  select '42501 a team link points at a request in the same game (game_registration_requests.team_request_id)'
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. A closed request stays closed
-- ═════════════════════════════════════════════════════════════════════════════

-- ── Club, rejected ──────────────────────────────────────────────────────────
update public.group_join_requests set status = 'rejected', decided_at = now(), decided_by_user_id = torny_rls.active_id()
 where id = torny_rls.club_req();
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.set_club_req($$status = 'pending'$$), torny_rls.club_closed(), 'club: a rejected request does not wait again');
select is(torny_rls.set_club_req($$status = 'approved'$$), torny_rls.club_closed(), 'club: nor is it approved');
select throws_ok($$select public.decide_join_request(torny_rls.club_req(), true)$$, 'P0001', 'already_decided',
  'club: decide_join_request answers that it is decided');
-- Two sessions do not fit in one test file, so this holds on to the lock itself.
select matches(pg_get_functiondef('public.decide_join_request(uuid, boolean)'::regprocedure),
  'where id = p_request_id\s+(--[^\n]*\s+)?for update;', 'club: decide_join_request locks the request while it decides');

-- ── Club, withdrawn ─────────────────────────────────────────────────────────
select torny_rls.as_service();
update public.group_join_requests set status = 'withdrawn', decided_by_user_id = torny_rls.outsider_id() where id = torny_rls.club_req();
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.set_club_req($$status = 'pending'$$), torny_rls.club_closed(), 'club: a withdrawn request does not wait again');
select is(torny_rls.set_club_req($$status = 'approved'$$), torny_rls.club_closed(), 'club: nor is it approved by an admin');
select is(torny_rls.set_club_req($$status = 'rejected'$$), torny_rls.club_closed(), 'club: nor turned down');
select is(torny_rls.set_club_req($$decided_at = null$$), torny_rls.club_closed(), 'club: its closing time stays');
select is(torny_rls.set_club_req($$status = status$$), 'ok', 'club: writing the same value works');
select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.set_club_req($$status = 'pending'$$), torny_rls.club_closed(), 'club: the same for the owner');
select torny_rls.as_user(torny_rls.outsider_id());
select is(torny_rls.set_club_req($$status = 'withdrawn'$$), 'no row', 'club: the requester has no waiting request to write');
select torny_rls.as_user(torny_rls.admin_id());
select is(torny_rls.set_club_req($$status = 'pending'$$), 'ok', 'club: a global admin is not stopped');

-- ── Club, approved ──────────────────────────────────────────────────────────
select torny_rls.as_service();
update public.group_join_requests set status = 'approved' where id = torny_rls.club_req();
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.set_club_req($$status = 'pending'$$), torny_rls.club_closed(), 'club: an approved request does not wait again');
select is(torny_rls.set_club_req($$status = 'withdrawn', decided_at = now()$$), 'ok', 'club: an approved request can still be closed');

-- ── Club, the person asks again ─────────────────────────────────────────────
select torny_rls.as_service();
update public.group_join_requests set status = 'withdrawn' where id = torny_rls.club_req();
select torny_rls.as_service_role();
update public.group_join_requests
   set status = 'pending', message = null, decided_at = null, decided_by_user_id = null, created_at = now()
 where id = torny_rls.club_req();
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.set_club_req($$status = 'rejected', decided_at = now(), decided_by_user_id = torny_rls.active_id()$$), 'ok',
  'club: a request the server opened again can be turned down');
select is(public.decide_join_request(torny_rls.club_req(), true), 'approved', 'club: or approved');

-- ── Game ────────────────────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.set_game_req($$status = 'approved', decided_at = now(), decided_by_user_id = torny_rls.flightmate_id()$$), 'ok',
  'game: the organiser approves a waiting request');
select is(torny_rls.set_game_req($$status = 'rejected', rejection_reason = 'fullt'$$), 'ok', 'game: or turns it down');
select is(torny_rls.set_game_req($$status = 'pending'$$, torny_rls.own_req()), torny_rls.game_closed(),
  'game: the organiser''s own closed request does not wait again');

select torny_rls.as_service();
update public.game_registration_requests set status = 'withdrawn', decided_at = now(), decided_by_user_id = user_id where id = torny_rls.game_req();
select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.set_game_req($$status = 'pending'$$), torny_rls.game_closed(), 'game: a withdrawn request does not wait again');
select is(torny_rls.set_game_req($$status = 'approved'$$), torny_rls.game_closed(), 'game: nor is it approved');
select is(torny_rls.set_game_req($$status = 'rejected'$$), torny_rls.game_closed(), 'game: nor turned down');
select is(torny_rls.set_game_req($$decided_at = null$$), torny_rls.game_closed(), 'game: its closing time stays');
select is(torny_rls.set_game_req($$status = status$$), 'ok', 'game: writing the same value works');
select torny_rls.as_user(torny_rls.outsider_id());
select is(torny_rls.set_game_req($$status = 'withdrawn'$$), 'no row', 'game: the player has no waiting request to write');

select torny_rls.as_service();
update public.game_registration_requests set status = 'rejected', rejection_reason = 'fullt' where id = torny_rls.game_req();
select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.set_game_req($$status = 'pending'$$), torny_rls.game_closed(), 'game: a rejected request does not wait again');
select is(torny_rls.set_game_req($$status = 'approved'$$), torny_rls.game_closed(), 'game: nor is a rejected one approved');
select torny_rls.as_user(torny_rls.admin_id());
select is(torny_rls.set_game_req($$status = 'pending'$$), 'ok', 'game: a global admin is not stopped');
select torny_rls.as_service_role();
select is(torny_rls.set_game_req($$status = 'pending', decided_at = null, decided_by_user_id = null, rejection_reason = null, created_at = now()$$), 'ok',
  'game: the server opens it when the player asks again');

select torny_rls.as_service();
update public.game_registration_requests set status = 'approved', rejection_reason = null where id = torny_rls.game_req();
select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.set_game_req($$status = 'pending'$$), torny_rls.game_closed(), 'game: an approved request does not wait again');
select is(torny_rls.set_game_req($$status = 'rejected', decided_at = now()$$), 'ok', 'game: an approved request can still be turned down');
select is(torny_rls.set_game_req($$status = 'withdrawn', decided_at = now()$$), 'ok', 'game: or withdrawn');

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. What a player sets when asking to join a game
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_service();
create or replace function torny_rls.send_request(p_user uuid, p_game uuid, p_status text default 'pending') returns void language sql as $$
  insert into public.game_registration_requests
    (game_id, user_id, status, message, created_at, decided_at, decided_by_user_id, rejection_reason,
     is_team_captain, team_name, team_request_id)
  values (p_game, p_user, p_status::public.registration_request_status, 'hei', now() - interval '3 days', now() - interval '2 days',
          torny_rls.flightmate_id(), 'fullt', true, 'Lag Test', torny_rls.other_req())
$$;
create or replace function torny_rls.sent(p_user uuid, p_game uuid) returns setof text language sql security definer as $$
  select concat_ws(' ', status, message, created_at = now(), coalesce((decided_at < now())::text, '-'),
                   coalesce(decided_by_user_id::text, '-'), coalesce(rejection_reason, '-'),
                   is_team_captain, coalesce(team_name, '-'), coalesce(team_request_id::text, '-'))
    from public.game_registration_requests where user_id = p_user and game_id = p_game
$$;
create or replace function torny_rls.server_set() returns text language sql immutable as $$ select 'pending hei t - - - f - -' $$;
create or replace function torny_rls.as_written(p_status text) returns text language sql immutable as $$
  select p_status || ' hei f true ' || torny_rls.flightmate_id() || ' fullt t Lag Test ' || torny_rls.other_req()
$$;

select torny_rls.as_user(torny_rls.submitted_id());
-- The status is not the player's, and no guard sets it: the insert policies ask for 'pending'.
select is(torny_rls.would($$insert into public.game_registration_requests (game_id, user_id, status) values (torny_rls.other_game_id(), torny_rls.submitted_id(), 'approved')$$),
  '42501 new row violates row-level security policy for table "game_registration_requests"',
  'send: a request to join a game is sent as pending');
select is(torny_rls.would($$insert into public.group_join_requests (group_id, user_id, status) values (torny_rls.group_id(), torny_rls.submitted_id(), 'approved')$$),
  '42501 new row violates row-level security policy for table "group_join_requests"',
  'send: and so is a request to join a club');
select is(torny_rls.would($$insert into public.group_join_requests (group_id, user_id, status) values (torny_rls.group_id(), torny_rls.submitted_id(), 'pending')$$),
  'ok', 'send: which the same person may send');
select lives_ok($$select torny_rls.send_request(torny_rls.submitted_id(), torny_rls.other_game_id())$$, 'send: a player sends a request');
select is(torny_rls.sent(torny_rls.submitted_id(), torny_rls.other_game_id()), torny_rls.server_set(),
  'send: the message is the player''s, the rest is the server''s');
select lives_ok($$insert into public.game_registration_requests (game_id, user_id) values (torny_rls.open_game_id(), torny_rls.submitted_id())$$,
  'send: a plain request needs only the game and the player');
select is(torny_rls.would($$insert into public.game_registration_requests (game_id, user_id, status) values (torny_rls.other_game_id(), torny_rls.outsider_id(), 'pending')$$),
  '42501 new row violates row-level security policy for table "game_registration_requests"',
  'send: a player does not send for another');

select torny_rls.as_user(torny_rls.flightmate_id());
select lives_ok($$select torny_rls.send_request(torny_rls.flightmate_id(), torny_rls.other_game_id())$$, 'send: the organiser sends their own');
select is(torny_rls.sent(torny_rls.flightmate_id(), torny_rls.other_game_id()), torny_rls.server_set(), 'send: and the same holds');

select torny_rls.as_user(torny_rls.guest_id());
select lives_ok($$insert into public.game_registration_requests (game_id, user_id, brought_by_user_id)
                    values (torny_rls.other_game_id(), torny_rls.guest_id(), torny_rls.active_id())$$, 'send: a request that names a host');
select torny_rls.as_service();
select results_eq(
  $$select status::text, brought_by_user_id from public.game_registration_requests
     where game_id = torny_rls.other_game_id() and user_id = torny_rls.guest_id()$$,
  $$values ('pending', null::uuid)$$,
  'send: who brought a guest is the server''s');

select torny_rls.as_user(torny_rls.admin_id());
select lives_ok($$select torny_rls.send_request(torny_rls.admin_id(), torny_rls.other_game_id())$$, 'send: a global admin is not stopped');
select is(torny_rls.sent(torny_rls.admin_id(), torny_rls.other_game_id()), torny_rls.as_written('pending'), 'send: and the row is as written');
select torny_rls.as_service_role();
select lives_ok($$select torny_rls.send_request(torny_rls.outsider_id(), torny_rls.other_game_id(), 'approved')$$, 'send: nor is the service role');
select is(torny_rls.sent(torny_rls.outsider_id(), torny_rls.other_game_id()), torny_rls.as_written('approved'), 'send: and that row is as written');
select torny_rls.as_service();

-- A new column must be placed: the player's, the guard's, or (as status) the insert policy's.
select columns_are('public', 'game_registration_requests', array[
  'id', 'game_id', 'user_id', 'status', 'message',
  'created_at', 'decided_at', 'decided_by_user_id', 'rejection_reason',
  'is_team_captain', 'team_name', 'team_request_id', 'brought_by_user_id'
], 'send: every column is the player''s, set in guard_game_registration_requests_self_insert, or held by the insert policy (status)');

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. A team link stays in the game
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.set_game_req($$team_request_id = torny_rls.game_req()$$, torny_rls.mate_req()), 'ok',
  'team: the organiser links two requests in the game');
select is(torny_rls.set_game_req($$team_request_id = torny_rls.other_req()$$, torny_rls.mate_req()), torny_rls.same_game(),
  'team: a request in another game is not a teammate, also when the organiser made both');
select torny_rls.as_service_role();
select is(torny_rls.set_game_req($$team_request_id = torny_rls.other_req()$$, torny_rls.mate_req()), 'ok', 'team: the service role is not stopped');
select torny_rls.as_user(torny_rls.admin_id());
select is(torny_rls.set_game_req($$team_request_id = torny_rls.other_req()$$, torny_rls.mate_req()), 'ok', 'team: nor is a global admin');
select torny_rls.as_service();
update public.game_registration_requests set team_request_id = torny_rls.other_req() where id = torny_rls.mate_req();
select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.set_game_req($$status = 'approved'$$, torny_rls.mate_req()), 'ok', 'team: the organiser decides a request whatever link it has');
select is(torny_rls.set_game_req($$team_request_id = null$$, torny_rls.mate_req()), 'ok', 'team: and may take the link away');

-- ── The guard is a trigger, not a call ──────────────────────────────────────
select torny_rls.as_service();
select ok(coalesce(not has_function_privilege(r.role, to_regprocedure('public.guard_game_registration_requests_self_insert()'), 'execute'), false),
          r.role || ' may not execute guard_game_registration_requests_self_insert')
  from (values ('anon'), ('authenticated')) as r(role);

select * from finish();
rollback;
