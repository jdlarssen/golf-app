-- supabase/tests/users_creator_select_rls_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- RLS integration test: the organiser of a game reads the users rows of its
-- players (#3042 K10-1, migration 0263), end-to-end against real roles.
--
-- The bug: the only SELECT policy on users was
--   "users select own or shared games" → own row, is_admin(), or a shared row
--   in game_players.
-- An organiser who does not play in their own game has no game_players row of
-- their own, so the shared-row branch never matches. 0071 and 0160 already let
-- them read the game and its roster; the names were the last missing link, and
-- the app (which reads the roster under RLS) showed «Ukjent spiller» for all.
--
--   UNCHANGED (asserted first, they hold before and after 0263):
--     A3  the organiser does not read a user without a row in their games → 0
--     A6  a stranger reads none of the players' rows                       → 0
--     A7  a player still reads their co-players                             → 3
--     A8  a player does not read the non-playing organiser's row            → 0
--     A10 anon reads no users rows                                          → 0
--   NEW (0263; red before the migration):
--     A1  the organiser reads the users row of every player                 → 4, names set
--     A2  the same through game_players joined to users (the app's shape)   → 4 of 4
--     A9  the organiser reads the players of their own draft                → all (1)
--   ANOTHER ORGANISER (the rule is per game, not «has created a game»):
--     A13 the organiser of game B reads none of game A's players            → 0
--         …and does read B's own player (control, so the 0 is not vacuous) → 1
--   UNCHANGED, columns and writes:
--     A4  the organiser cannot read email, friend_code or guest_created_by
--         of a player                                                       → 42501
--     A5  the organiser's UPDATE of a player's users row                    → 0 rows
--   THE FUNCTION:
--     A11 SECURITY DEFINER, search_path set, anon without EXECUTE, authenticated with
--     A12 a stranger calling it with a player's id                          → false
--
-- A11 and A12 look the function up by name (to_regprocedure, dynamic SQL), so
-- before 0263 they fail instead of aborting the transaction, and the red run
-- still reports A1, A2 and A9.
--
-- Every probe and its check are separate statements where a write is involved:
-- a check in the same statement as the write reads the pre-write snapshot (#1910).
--
-- Run via:  supabase test db   (see supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

\ir fixtures/rls_helpers.psql

-- ── Fixture ids local to this suite ──────────────────────────────────────────
create or replace function torny_rls.uc_draft() returns uuid language sql immutable as $$
  select '00000000-0000-4000-a000-0000000000b3'::uuid $$;
create or replace function torny_rls.uc_draft_player() returns uuid language sql immutable as $$
  select '00000000-0000-4000-a000-0000000000db'::uuid $$;
-- Game B: organised by a second non-admin who does not play in game A, with a
-- player of its own.
create or replace function torny_rls.uc_game_b() returns uuid language sql immutable as $$
  select '00000000-0000-4000-a000-0000000000b4'::uuid $$;
create or replace function torny_rls.uc_other_organiser() returns uuid language sql immutable as $$
  select '00000000-0000-4000-a000-0000000000dc'::uuid $$;
create or replace function torny_rls.uc_b_player() returns uuid language sql immutable as $$
  select '00000000-0000-4000-a000-0000000000dd'::uuid $$;

-- ── Probe helpers (local to this suite) ──────────────────────────────────────
-- try_rename(target): the current impersonated user renames another user's
-- row. Returns the row count; 42501 counts as 0 (nothing was written).
create or replace function torny_rls.uc_try_rename(p_target uuid) returns int
  language plpgsql as $$
  declare v_rows int;
  begin
    update public.users set name = 'UC Hostile' where id = p_target;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception when insufficient_privilege then return 0;
  end;
$$;

-- call_fn(target): the new function through dynamic SQL, so a missing
-- function (before 0263) gives NULL instead of aborting the transaction.
create or replace function torny_rls.uc_call_fn(p_target uuid) returns boolean
  language plpgsql as $$
  declare v_result boolean;
  begin
    execute 'select public.is_player_in_own_game($1)' into v_result using p_target;
    return v_result;
  exception when undefined_function then return null;
  end;
$$;

-- ── Seed ─────────────────────────────────────────────────────────────────────
-- seed_active_game() builds an ACTIVE game created_by admin_id with five players
-- (admin, active, flightmate, withdrawn, submitted); outsider_id is a user but
-- not on the roster. As in game_players_creator_select_rls_test.sql:
--   • created_by → outsider_id: a NON-ADMIN organiser who does not play.
--   • withdrawn_id's roster row is deleted: they become the stranger, and the
--     user without a row in the organiser's games.
-- On top: a draft D, organised by outsider_id, with one player of its own
-- (uc_draft_player), for A9. And game B, organised by uc_other_organiser with
-- uc_b_player on it, for A13.
select torny_rls.as_service();
select torny_rls.seed_active_game();

update public.games set created_by = torny_rls.outsider_id()
  where id = torny_rls.game_id();

delete from public.game_players
  where game_id = torny_rls.game_id() and user_id = torny_rls.withdrawn_id();

insert into auth.users (id, instance_id, aud, role, email) values
  (torny_rls.uc_draft_player(), '00000000-0000-0000-0000-000000000000'::uuid,
   'authenticated', 'authenticated', 'rls-uc-draft@example.test'),
  (torny_rls.uc_other_organiser(), '00000000-0000-0000-0000-000000000000'::uuid,
   'authenticated', 'authenticated', 'rls-uc-other-organiser@example.test'),
  (torny_rls.uc_b_player(), '00000000-0000-0000-0000-000000000000'::uuid,
   'authenticated', 'authenticated', 'rls-uc-b-player@example.test');
insert into public.users (id, email, name, is_admin) values
  (torny_rls.uc_draft_player(), 'rls-uc-draft@example.test', 'RLS Draft Player', false),
  (torny_rls.uc_other_organiser(), 'rls-uc-other-organiser@example.test', 'RLS Other Organiser', false),
  (torny_rls.uc_b_player(), 'rls-uc-b-player@example.test', 'RLS B Player', false)
  on conflict (id) do update
    set email = excluded.email, name = excluded.name, is_admin = excluded.is_admin;

insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, registration_mode)
  values (torny_rls.uc_draft(), 'UC Draft', torny_rls.course_id(), torny_rls.tee_box_id(),
          'draft', 'solo_strokeplay', torny_rls.outsider_id(), 'invite_only');
insert into public.game_players (game_id, user_id, accepted_at)
  values (torny_rls.uc_draft(), torny_rls.uc_draft_player(), null);

insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, registration_mode)
  values (torny_rls.uc_game_b(), 'UC Game B', torny_rls.course_id(), torny_rls.tee_box_id(),
          'scheduled', 'solo_strokeplay', torny_rls.uc_other_organiser(), 'invite_only');
insert into public.game_players (game_id, user_id, accepted_at)
  values (torny_rls.uc_game_b(), torny_rls.uc_b_player(), null);

-- ═════════════════════════════════════════════════════════════════════════════
-- UNCHANGED — nobody else reads more
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.outsider_id());

select is(
  (select count(*) from public.users where id = torny_rls.withdrawn_id()),
  0::bigint,
  'A3: the organiser does not read a user without a row in their games'
);

select torny_rls.as_user(torny_rls.withdrawn_id());

select is(
  (select count(*) from public.users
    where id in (torny_rls.admin_id(), torny_rls.active_id(),
                 torny_rls.flightmate_id(), torny_rls.submitted_id(),
                 torny_rls.uc_draft_player())),
  0::bigint,
  'A6: a stranger (not player, not organiser, not admin) reads none of the players'
);

select torny_rls.as_user(torny_rls.active_id());

select is(
  (select count(*) from public.users
    where id in (torny_rls.admin_id(), torny_rls.flightmate_id(), torny_rls.submitted_id())),
  3::bigint,
  'A7: a player still reads their co-players'
);

select is(
  (select count(*) from public.users where id = torny_rls.outsider_id()),
  0::bigint,
  'A8: a player does not read the row of the organiser who does not play (one way only)'
);

select set_config('role', 'anon', true);
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);

select is(
  (select count(*) from public.users),
  0::bigint,
  'A10: anon reads no users rows'
);

-- ═════════════════════════════════════════════════════════════════════════════
-- NEW (0263) — the organiser who does not play reads the players' names
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.outsider_id());

select is(
  (select count(*) from public.users
    where id in (torny_rls.admin_id(), torny_rls.active_id(),
                 torny_rls.flightmate_id(), torny_rls.submitted_id())
      and name is not null),
  4::bigint,
  'A1: the organiser reads the users row, with the name, of every player in the game'
);

-- The app's query: game_players with users embedded (gameBundleRows.ts).
select is(
  (select count(u.id) from public.game_players gp
     left join public.users u on u.id = gp.user_id
    where gp.game_id = torny_rls.game_id()),
  4::bigint,
  'A2: game_players joined to users gives 4 of 4 players with a users row'
);

select is(
  (select count(*) from public.users where id = torny_rls.uc_draft_player()),
  1::bigint,
  'A9: the organiser reads the players of their own draft'
);

-- ═════════════════════════════════════════════════════════════════════════════
-- ANOTHER ORGANISER — the rule is per game, not «the caller created a game»
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.uc_other_organiser());

select is(
  (select count(*) from public.users
    where id in (torny_rls.admin_id(), torny_rls.active_id(),
                 torny_rls.flightmate_id(), torny_rls.submitted_id())),
  0::bigint,
  'A13: the organiser of game B reads none of game A''s players'
);

select is(
  (select count(*) from public.users where id = torny_rls.uc_b_player()),
  1::bigint,
  'A13 control: the organiser of game B reads B''s own player'
);

-- ═════════════════════════════════════════════════════════════════════════════
-- UNCHANGED — the private columns and the rows themselves stay closed
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.outsider_id());

select throws_ok(
  format('select email from public.users where id = %L', torny_rls.active_id()),
  '42501',
  null,
  'A4: the organiser cannot read a player''s email'
);

select throws_ok(
  format('select friend_code from public.users where id = %L', torny_rls.active_id()),
  '42501',
  null,
  'A4: the organiser cannot read a player''s friend_code'
);

select throws_ok(
  format('select guest_created_by from public.users where id = %L', torny_rls.active_id()),
  '42501',
  null,
  'A4: the organiser cannot read a player''s guest_created_by'
);

select is(
  torny_rls.uc_try_rename(torny_rls.active_id()),
  0,
  'A5: the organiser''s UPDATE of a player''s users row matches 0 rows'
);

select torny_rls.as_service();

select is(
  (select name from public.users where id = torny_rls.active_id()),
  'RLS Active',
  'A5: the player''s name is untouched'
);

-- ═════════════════════════════════════════════════════════════════════════════
-- THE FUNCTION — hardened like every SECURITY DEFINER helper
-- ═════════════════════════════════════════════════════════════════════════════
select ok(
  coalesce((select prosecdef from pg_proc
             where oid = to_regprocedure('public.is_player_in_own_game(uuid)')), false),
  'A11: is_player_in_own_game is SECURITY DEFINER'
);

select ok(
  coalesce((select proconfig::text like '%search_path%' from pg_proc
             where oid = to_regprocedure('public.is_player_in_own_game(uuid)')), false),
  'A11: is_player_in_own_game has search_path set'
);

-- CASE, not AND: only CASE promises that the privilege check never runs on a
-- function that does not exist (which would abort the transaction).
select ok(
  case when to_regprocedure('public.is_player_in_own_game(uuid)') is null then false
       else not has_function_privilege('anon', 'public.is_player_in_own_game(uuid)', 'EXECUTE')
  end,
  'A11: anon cannot EXECUTE is_player_in_own_game'
);

select ok(
  case when to_regprocedure('public.is_player_in_own_game(uuid)') is null then false
       else has_function_privilege('authenticated', 'public.is_player_in_own_game(uuid)', 'EXECUTE')
  end,
  'A11: authenticated can EXECUTE is_player_in_own_game'
);

select torny_rls.as_user(torny_rls.withdrawn_id());

select is(
  torny_rls.uc_call_fn(torny_rls.active_id()),
  false,
  'A12: a stranger calling the function with a player''s id gets false'
);

select * from finish();
rollback;
