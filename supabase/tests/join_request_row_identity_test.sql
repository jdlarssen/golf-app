-- supabase/tests/join_request_row_identity_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- A request to join keeps what it is for and whom it is for (#3192, 0278).
--
--   group_join_requests          keeps id, group_id, user_id
--   game_registration_requests   keeps id, game_id, user_id, brought_by_user_id,
--                                and a player changes only `status` on their own
--
-- The guards are guard_group_join_requests_self_update and
-- guard_game_registration_requests_self_update. They hold for every signed-in
-- user who is not a global admin. What each person may decide or withdraw is
-- the UPDATE policies' rule, and is tested in the two *_self_update_rls suites.
--
-- would(sql) runs one write as the current user and undoes it, so no case sees
-- another case's write. It answers with the SQLSTATE and the message: a policy
-- refuses with 42501 too, and only the message says that the guard did.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(61);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();
select torny_rls.seed_group_join();

-- ── Who and what ────────────────────────────────────────────────────────────
-- Club: flightmate owns it, active is its admin, outsider asks to join.
--   Both run the other club too. admin is a global admin, and a club admin here
--   so that the policy lets the write reach the guard.
-- Game: flightmate organises it and one more, and has asked to play in it.
--   outsider asks to join, active and withdrawn are signed up, and active has
--   brought the guest. active is signed up for the other game too, and there is
--   one more guest, so that guard_brought_guest lets those writes on.
create or replace function torny_rls.other_group_id() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000e1'::uuid $$;
create or replace function torny_rls.open_game_id()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000a1'::uuid $$;
create or replace function torny_rls.other_game_id()  returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000a2'::uuid $$;
create or replace function torny_rls.guest_id()       returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000d6'::uuid $$;
create or replace function torny_rls.other_guest_id() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000d7'::uuid $$;
create or replace function torny_rls.club_req()       returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000b0'::uuid $$;
create or replace function torny_rls.game_req()       returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000b1'::uuid $$;
create or replace function torny_rls.guest_req()      returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000b2'::uuid $$;
create or replace function torny_rls.new_id()         returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000000bf'::uuid $$;

update public.group_join_requests set id = torny_rls.club_req()
 where group_id = torny_rls.group_id() and user_id = torny_rls.outsider_id();
insert into public.groups (id, name, created_by)
  values (torny_rls.other_group_id(), 'RLS Other Club', torny_rls.flightmate_id());
insert into public.group_members (group_id, user_id, role) values
  (torny_rls.group_id(),       torny_rls.active_id(),     'admin'),
  (torny_rls.group_id(),       torny_rls.admin_id(),      'admin'),
  (torny_rls.other_group_id(), torny_rls.flightmate_id(), 'owner'),
  (torny_rls.other_group_id(), torny_rls.active_id(),     'admin');

insert into auth.users (id, instance_id, aud, role, email) values
  (torny_rls.guest_id(), '00000000-0000-0000-0000-000000000000'::uuid,
   'authenticated', 'authenticated', 'rls-guest@example.test'),
  (torny_rls.other_guest_id(), '00000000-0000-0000-0000-000000000000'::uuid,
   'authenticated', 'authenticated', 'rls-other-guest@example.test');
insert into public.users (id, email, name, is_guest) values
  (torny_rls.guest_id(),       'rls-guest@example.test',       'RLS Guest',       true),
  (torny_rls.other_guest_id(), 'rls-other-guest@example.test', 'RLS Other Guest', true)
  on conflict (id) do update set name = excluded.name, is_guest = excluded.is_guest;

insert into public.games (id, name, game_mode, mode_config, status, registration_mode, registration_type, created_by)
values
  (torny_rls.open_game_id(),  'RLS Open Game',  'stableford', '{}'::jsonb, 'scheduled', 'manual_approval', 'solo', torny_rls.flightmate_id()),
  (torny_rls.other_game_id(), 'RLS Other Game', 'stableford', '{}'::jsonb, 'scheduled', 'manual_approval', 'solo', torny_rls.flightmate_id());
insert into public.game_players (game_id, user_id, team_number, flight_number, accepted_at) values
  (torny_rls.open_game_id(), torny_rls.active_id(),    1, 1, now()),
  (torny_rls.open_game_id(), torny_rls.withdrawn_id(), 1, 1, now()),
  (torny_rls.other_game_id(), torny_rls.active_id(),   1, 1, now());
insert into public.game_registration_requests (id, game_id, user_id, status)
  values (torny_rls.game_req(), torny_rls.open_game_id(), torny_rls.outsider_id(), 'pending');
insert into public.game_registration_requests (game_id, user_id, status)
  values (torny_rls.open_game_id(), torny_rls.flightmate_id(), 'pending');
insert into public.game_registration_requests (id, game_id, user_id, status, brought_by_user_id)
  values (torny_rls.guest_req(), torny_rls.open_game_id(), torny_rls.guest_id(), 'approved', torny_rls.active_id());
insert into public.game_players (game_id, user_id, team_number, flight_number, accepted_at)
  values (torny_rls.open_game_id(), torny_rls.guest_id(), 1, 1, now());

-- The role the server's key gives: service_role, and a token without a person.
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
create or replace function torny_rls.set_game_req(p_set text) returns text language sql as $$
  select torny_rls.would(format('update public.game_registration_requests set %s where id = %L', p_set, torny_rls.game_req()))
$$;
create or replace function torny_rls.set_guest_req(p_set text) returns text language sql as $$
  select torny_rls.would(format('update public.game_registration_requests set %s where id = %L', p_set, torny_rls.guest_req()))
$$;
create or replace function torny_rls.club_keeps() returns text language sql immutable as $$
  select '42501 a request keeps its club and the person who asked (group_join_requests.id, group_id, user_id)'
$$;
create or replace function torny_rls.game_keeps() returns text language sql immutable as $$
  select '42501 a request keeps its game, the person it is for and who brought them (game_registration_requests.id, game_id, user_id, brought_by_user_id)'
$$;
create or replace function torny_rls.only_status() returns text language sql immutable as $$
  select '42501 only the status may change on your own request (public.game_registration_requests)'
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- group_join_requests
-- ═════════════════════════════════════════════════════════════════════════════

-- ── The person who asked ────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.outsider_id());
select is(torny_rls.set_club_req($$status = 'withdrawn'$$), 'ok', 'club: the requester withdraws');
select is(torny_rls.set_club_req($$status = 'withdrawn', group_id = torny_rls.other_group_id()$$), torny_rls.club_keeps(),
  'club: the requester''s request keeps its club');
select is(torny_rls.set_club_req($$status = 'withdrawn', user_id = torny_rls.submitted_id()$$), torny_rls.club_keeps(),
  'club: the requester''s request keeps its person');
select is(torny_rls.set_club_req($$status = 'withdrawn', id = torny_rls.new_id()$$), torny_rls.club_keeps(),
  'club: the requester''s request keeps its id');
select is(torny_rls.set_club_req($$status = 'withdrawn', message = 'hei'$$),
  '42501 Only your request status may change on self-withdraw (public.group_join_requests)',
  'club: the requester leaves the message alone');
select is(torny_rls.set_club_req($$status = 'withdrawn', id = id, group_id = group_id, user_id = user_id$$), 'ok',
  'club: writing the same three values works for the requester');

-- ── A club admin and the club owner ─────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.set_club_req($$status = 'approved', decided_at = now(), decided_by_user_id = torny_rls.active_id()$$), 'ok',
  'club: an admin writes the decision');
select is(torny_rls.set_club_req($$group_id = torny_rls.other_group_id()$$), torny_rls.club_keeps(),
  'club: the club stays, also when the admin runs the other one');
select is(torny_rls.set_club_req($$user_id = torny_rls.submitted_id()$$), torny_rls.club_keeps(), 'club: the person stays for an admin');
select is(torny_rls.set_club_req($$id = torny_rls.new_id()$$), torny_rls.club_keeps(), 'club: the id stays for an admin');
select is(torny_rls.set_club_req($$status = 'rejected', id = id, group_id = group_id, user_id = user_id$$), 'ok',
  'club: writing the same three values works for an admin');

select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.set_club_req($$status = 'rejected', decided_at = now(), decided_by_user_id = torny_rls.flightmate_id()$$), 'ok',
  'club: the owner writes the decision');
select is(torny_rls.set_club_req($$group_id = torny_rls.other_group_id()$$), torny_rls.club_keeps(), 'club: the club stays for the owner');
select is(torny_rls.set_club_req($$user_id = torny_rls.submitted_id()$$), torny_rls.club_keeps(), 'club: the person stays for the owner');
select is(torny_rls.set_club_req($$id = torny_rls.new_id()$$), torny_rls.club_keeps(), 'club: the id stays for the owner');

-- ── A global admin and the service role ─────────────────────────────────────
select torny_rls.as_user(torny_rls.admin_id());
select is(torny_rls.set_club_req($$id = torny_rls.new_id(), user_id = torny_rls.submitted_id()$$), 'ok',
  'club: a global admin is not stopped');
select torny_rls.as_service();
select is(torny_rls.set_club_req($$id = torny_rls.new_id(), group_id = torny_rls.other_group_id(), user_id = torny_rls.submitted_id()$$), 'ok',
  'club: nor is the database owner without a user');
select torny_rls.as_service_role();
select is(torny_rls.set_club_req($$id = torny_rls.new_id(), group_id = torny_rls.other_group_id(), user_id = torny_rls.submitted_id()$$), 'ok',
  'club: nor is the service role');
select torny_rls.as_service();

-- ── The two ways a request is closed, for real ──────────────────────────────
select torny_rls.as_user(torny_rls.outsider_id());
update public.group_join_requests set status = 'withdrawn' where id = torny_rls.club_req();
select torny_rls.as_service();
select results_eq(
  $$select status::text, decided_at = now(), decided_by_user_id from public.group_join_requests where id = torny_rls.club_req()$$,
  $$values ('withdrawn', true, torny_rls.outsider_id())$$,
  'club: a withdrawal is stamped with the time and the requester');

update public.group_join_requests set status = 'pending', decided_at = null, decided_by_user_id = null where id = torny_rls.club_req();
select torny_rls.as_user(torny_rls.active_id());
select is(public.decide_join_request(torny_rls.club_req(), true), 'approved', 'club: an admin approves with decide_join_request');
select torny_rls.as_service();
select results_eq(
  $$select r.status::text, r.decided_by_user_id, m.role::text from public.group_join_requests r
      join public.group_members m on m.group_id = r.group_id and m.user_id = r.user_id
     where r.id = torny_rls.club_req()$$,
  $$values ('approved', torny_rls.active_id(), 'member')$$,
  'club: the requester is a member');

-- ═════════════════════════════════════════════════════════════════════════════
-- game_registration_requests
-- ═════════════════════════════════════════════════════════════════════════════

-- ── The player who asked ────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.outsider_id());
select is(torny_rls.set_game_req($$status = 'withdrawn'$$), 'ok', 'game: the player withdraws');
select is(torny_rls.set_game_req($$status = 'withdrawn', id = id, game_id = game_id, user_id = user_id,
                                   brought_by_user_id = brought_by_user_id, message = message$$), 'ok',
  'game: writing the same values works for the player');
select is(torny_rls.set_game_req($$status = 'withdrawn', game_id = torny_rls.other_game_id()$$), torny_rls.game_keeps(),
  'game: the player''s request keeps its game');
select is(torny_rls.set_game_req($$status = 'withdrawn', id = torny_rls.new_id()$$), torny_rls.game_keeps(),
  'game: the player''s request keeps its id');
select is(torny_rls.set_game_req($$status = 'withdrawn', user_id = torny_rls.submitted_id()$$), torny_rls.game_keeps(),
  'game: the player''s request keeps its person');
select is(torny_rls.set_game_req('status = ''withdrawn'', ' || c.col), torny_rls.only_status(),
          'game: the player leaves alone: ' || c.col)
  from (values
    ('message = ''hei'''),
    ('team_name = ''Lag Test'''),
    ('is_team_captain = true'),
    ('team_request_id = torny_rls.guest_req()'),
    ('rejection_reason = ''fullt'''),
    ('decided_at = now()'),
    ('decided_by_user_id = torny_rls.flightmate_id()'),
    ('created_at = created_at - interval ''1 day''')
  ) as c(col);

-- ── The organiser ───────────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.set_game_req($$status = 'approved', decided_at = now(), decided_by_user_id = torny_rls.flightmate_id()$$), 'ok',
  'game: the organiser approves');
select is(torny_rls.set_game_req($$status = 'rejected', decided_at = now(), decided_by_user_id = torny_rls.flightmate_id(), rejection_reason = 'fullt'$$), 'ok',
  'game: the organiser turns down with a reason');
select is(torny_rls.set_game_req($$team_name = 'Lag Test', is_team_captain = true$$), 'ok', 'game: the organiser sets the team');
select is(torny_rls.would(format(
    $$update public.game_registration_requests set status = 'approved', decided_at = now(), decided_by_user_id = user_id where game_id = %L and user_id = %L$$,
    torny_rls.open_game_id(), torny_rls.flightmate_id())), 'ok',
  'game: the organiser decides their own request too');
select is(torny_rls.set_game_req($$status = 'approved', id = id, game_id = game_id, user_id = user_id,
                                   brought_by_user_id = brought_by_user_id$$), 'ok',
  'game: writing the same values works for the organiser');
select is(torny_rls.set_game_req($$game_id = torny_rls.other_game_id()$$), torny_rls.game_keeps(),
  'game: the game stays, also when the organiser made the other one');
select is(torny_rls.set_game_req($$user_id = torny_rls.submitted_id()$$), torny_rls.game_keeps(), 'game: the person stays for the organiser');
select is(torny_rls.set_game_req($$id = torny_rls.new_id()$$), torny_rls.game_keeps(), 'game: the id stays for the organiser');
select is(torny_rls.set_guest_req($$brought_by_user_id = torny_rls.withdrawn_id()$$), torny_rls.game_keeps(),
  'game: a guest stays with the player who brought them');
select is(torny_rls.set_guest_req($$brought_by_user_id = null$$), torny_rls.game_keeps(),
  'game: and does not lose that player');
select is(torny_rls.set_guest_req($$game_id = torny_rls.other_game_id()$$), torny_rls.game_keeps(),
  'game: a guest''s request keeps its game');
select is(torny_rls.set_guest_req($$user_id = torny_rls.other_guest_id()$$), torny_rls.game_keeps(),
  'game: a guest''s request keeps its person');
select is(torny_rls.set_guest_req($$id = torny_rls.new_id()$$), torny_rls.game_keeps(),
  'game: a guest''s request keeps its id');
select torny_rls.as_service();
update public.game_registration_requests set brought_by_user_id = null where id = torny_rls.guest_req();
select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.set_guest_req($$brought_by_user_id = torny_rls.active_id()$$), torny_rls.game_keeps(),
  'game: a guest nobody brought does not get a player');
select torny_rls.as_service();
update public.game_registration_requests set brought_by_user_id = torny_rls.active_id() where id = torny_rls.guest_req();

-- ── A global admin and the service role ─────────────────────────────────────
select torny_rls.as_user(torny_rls.admin_id());
select is(torny_rls.set_game_req($$game_id = torny_rls.other_game_id(), user_id = torny_rls.submitted_id(), id = torny_rls.new_id(), message = 'hei'$$), 'ok',
  'game: a global admin is not stopped');
select is(torny_rls.set_guest_req($$brought_by_user_id = null$$), 'ok', 'game: nor with the host of a guest');
select torny_rls.as_service();
select is(torny_rls.set_game_req($$game_id = torny_rls.other_game_id(), user_id = torny_rls.submitted_id(), id = torny_rls.new_id(), message = 'hei'$$), 'ok',
  'game: nor is the database owner without a user');
select is(torny_rls.set_guest_req($$brought_by_user_id = null$$), 'ok', 'game: nor with the host of a guest, as the database owner');
select torny_rls.as_service_role();
select is(torny_rls.set_game_req($$game_id = torny_rls.other_game_id(), user_id = torny_rls.submitted_id(), id = torny_rls.new_id(), message = 'hei'$$), 'ok',
  'game: nor is the service role');

-- ── The player who brought the guest ────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.set_guest_req($$status = 'withdrawn'$$), 'no row',
  'guest: the player who brought them does not write the guest''s request');

-- ── A player leaves before the start, and the guest follows ─────────────────
select torny_rls.as_user(torny_rls.active_id());
delete from public.game_players where game_id = torny_rls.open_game_id() and user_id = torny_rls.active_id();
select torny_rls.as_service();
select is((select count(*)::int from public.game_players
            where game_id = torny_rls.open_game_id() and user_id = torny_rls.active_id()), 0,
  'guest: the player has left');
select is((select count(*)::int from public.game_players
            where game_id = torny_rls.open_game_id() and user_id = torny_rls.guest_id()), 0,
  'guest: the guest''s seat goes too');
select results_eq(
  $$select status::text, decided_by_user_id from public.game_registration_requests where id = torny_rls.guest_req()$$,
  $$values ('withdrawn', torny_rls.active_id())$$,
  'guest: the guest''s request is withdrawn');

-- ── The guards are triggers, not calls ──────────────────────────────────────
select ok(not has_function_privilege(r.role, to_regprocedure(f.fn), 'execute'), r.role || ' may not execute ' || f.fn)
  from (values ('anon'), ('authenticated')) as r(role),
       (values ('public.guard_group_join_requests_self_update()'),
               ('public.guard_game_registration_requests_self_update()')) as f(fn);

select * from finish();
rollback;
