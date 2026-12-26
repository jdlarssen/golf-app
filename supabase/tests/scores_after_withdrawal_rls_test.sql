-- supabase/tests/scores_after_withdrawal_rls_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 0286: a scorekeeper who has withdrawn may keep entering strokes for
-- the others in the group, and nothing more.
--
-- Fixtures (sw_ = strokes after withdrawal):
--   GF stableford, active, closest to pin on hole 7. Six active players, so the
--      flight number decides who is in the group:
--      flight 1 = keeper (withdrawn), mate, mate2, delivered (card in),
--                 gone (withdrawn)
--      flight 2 = other, other2, other3
--   GS stableford, active, no flights: keeper (withdrawn) plus mate, mate2,
--      other, other2. Four active players, so everyone is one flight.
--   out plays in neither game. created_by is the rig's admin, who plays in
--   neither, so no organiser policy helps anyone here.
--
-- Every «refused» for the keeper outside the strokes has an active player doing
-- the same thing at the end of the file, so the refusal is about the withdrawal
-- and not about the fixture.
--
-- No savepoints: the file also runs as a rolled-back probe against staging.
-- Depends on 0286. Run via: supabase test db (see supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

\ir fixtures/rls_helpers.psql

-- ── Scenario-local fixtures ──────────────────────────────────────────────────
create or replace function torny_rls.sw_user(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-a000-0286000000' || lpad(n::text, 2, '0'))::uuid
$$;
create or replace function torny_rls.sw_gf() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-028600000101'::uuid $$;
create or replace function torny_rls.sw_gs() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-028600000102'::uuid $$;

create or replace function torny_rls.sw_keeper()    returns uuid language sql immutable as $$ select torny_rls.sw_user(1) $$;
create or replace function torny_rls.sw_mate()      returns uuid language sql immutable as $$ select torny_rls.sw_user(2) $$;
create or replace function torny_rls.sw_mate2()     returns uuid language sql immutable as $$ select torny_rls.sw_user(3) $$;
create or replace function torny_rls.sw_delivered() returns uuid language sql immutable as $$ select torny_rls.sw_user(4) $$;
create or replace function torny_rls.sw_gone()      returns uuid language sql immutable as $$ select torny_rls.sw_user(5) $$;
create or replace function torny_rls.sw_other()     returns uuid language sql immutable as $$ select torny_rls.sw_user(6) $$;
create or replace function torny_rls.sw_other2()    returns uuid language sql immutable as $$ select torny_rls.sw_user(7) $$;
create or replace function torny_rls.sw_other3()    returns uuid language sql immutable as $$ select torny_rls.sw_user(8) $$;
create or replace function torny_rls.sw_out()       returns uuid language sql immutable as $$ select torny_rls.sw_user(9) $$;

-- The current user writes a stroke for p_target. True only when a row was
-- written; a policy refusal and a filtered row (0 rows) both count as refused.
create or replace function torny_rls.sw_insert(p_game uuid, p_target uuid, p_hole int, p_entered_by uuid default null)
  returns boolean language plpgsql as $$
begin
  insert into public.scores (game_id, user_id, hole_number, strokes, entered_by, client_updated_at)
    values (p_game, p_target, p_hole, 4, coalesce(p_entered_by, auth.uid()), now());
  return true;
exception when insufficient_privilege then return false;
end;
$$;
create or replace function torny_rls.sw_update(p_game uuid, p_target uuid, p_hole int)
  returns boolean language plpgsql as $$
declare v_rows int;
begin
  update public.scores set strokes = 7, entered_by = auth.uid(), client_updated_at = now()
   where game_id = p_game and user_id = p_target and hole_number = p_hole;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
exception when insufficient_privilege then return false;
end;
$$;

-- The way the web and the app write a stroke. The strokes the rpc answers with,
-- or null when it was refused.
create or replace function torny_rls.sw_rpc(p_target uuid, p_hole int, p_strokes int)
  returns int language plpgsql as $$
declare v_row record;
begin
  select * into v_row from public.upsert_score_if_newer(
    p_game_id => torny_rls.sw_gf(), p_user_id => p_target, p_hole_number => p_hole,
    p_strokes => p_strokes, p_entered_by => auth.uid(), p_client_updated_at => now(), p_putts => 2);
  return case when v_row.was_applied then v_row.strokes end;
exception when insufficient_privilege then return null;
end;
$$;

-- The current user delivers, approves or reopens p_target's card in GF.
create or replace function torny_rls.sw_card(p_what text, p_target uuid)
  returns boolean language plpgsql as $$
declare v_rows int;
begin
  if p_what = 'deliver' then
    update public.game_players set submitted_at = now()
     where game_id = torny_rls.sw_gf() and user_id = p_target;
  elsif p_what = 'approve' then
    update public.game_players set approved_at = now(), approved_by_user_id = auth.uid()
     where game_id = torny_rls.sw_gf() and user_id = p_target;
  elsif p_what = 'reopen' then
    update public.game_players set submitted_at = null, approved_at = null, approved_by_user_id = null
     where game_id = torny_rls.sw_gf() and user_id = p_target;
  else
    raise exception 'unknown action %', p_what;
  end if;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
exception when insufficient_privilege then return false;
end;
$$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- ── Seed ──────────────────────────────────────────────────────────────────────
-- seed_active_game() gives the course and the tee. Its own game is not used.
select torny_rls.as_service();
select torny_rls.seed_active_game();

insert into auth.users (id, instance_id, aud, role, email)
select torny_rls.sw_user(n), '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
       'rls-' || torny_rls.sw_user(n)::text || '@example.test'
  from generate_series(1, 9) as n;
update public.users set is_admin = false, name = 'SW ' || right(id::text, 2), nickname = null
 where id::text like '00000000-0000-4000-a000-0286000000%';

insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, started_at,
                          side_tournament_enabled, side_ld_count, side_ctp_count, side_ctp_holes) values
  (torny_rls.sw_gf(), 'SW GF', torny_rls.course_id(), torny_rls.tee_box_id(), 'active', 'stableford',
   torny_rls.admin_id(), now(), true, 0, 1, '{7}'),
  (torny_rls.sw_gs(), 'SW GS', torny_rls.course_id(), torny_rls.tee_box_id(), 'active', 'stableford',
   torny_rls.admin_id(), now(), false, 0, 0, null);

insert into public.game_players (game_id, user_id, team_number, flight_number, submitted_at, withdrawn_at, withdrawn_by_user_id) values
  (torny_rls.sw_gf(), torny_rls.sw_keeper(),    null, 1, null,  now(), torny_rls.sw_keeper()),
  (torny_rls.sw_gf(), torny_rls.sw_mate(),      null, 1, null,  null,  null),
  (torny_rls.sw_gf(), torny_rls.sw_mate2(),     null, 1, null,  null,  null),
  (torny_rls.sw_gf(), torny_rls.sw_delivered(), null, 1, now(), null,  null),
  (torny_rls.sw_gf(), torny_rls.sw_gone(),      null, 1, null,  now(), torny_rls.sw_gone()),
  (torny_rls.sw_gf(), torny_rls.sw_other(),     null, 2, null,  null,  null),
  (torny_rls.sw_gf(), torny_rls.sw_other2(),    null, 2, null,  null,  null),
  (torny_rls.sw_gf(), torny_rls.sw_other3(),    null, 2, null,  null,  null),
  (torny_rls.sw_gs(), torny_rls.sw_keeper(),    null, null, null, now(), torny_rls.sw_keeper()),
  (torny_rls.sw_gs(), torny_rls.sw_mate(),      null, null, null, null, null),
  (torny_rls.sw_gs(), torny_rls.sw_mate2(),     null, null, null, null, null),
  (torny_rls.sw_gs(), torny_rls.sw_other(),     null, null, null, null, null),
  (torny_rls.sw_gs(), torny_rls.sw_other2(),    null, null, null, null, null);

-- Rows the update cases try to change: hole 1 for everyone in both games.
insert into public.scores (game_id, user_id, hole_number, strokes, entered_by, client_updated_at)
select gp.game_id, gp.user_id, 1, 3, gp.user_id, now() - interval '1 hour'
  from public.game_players gp
 where gp.game_id in (torny_rls.sw_gf(), torny_rls.sw_gs());

-- ═════════════════════════════════════════════════════════════════════════════
-- The function: signed-in callers only
-- ═════════════════════════════════════════════════════════════════════════════
select ok(
  exists (
    select 1 from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = 'can_enter_strokes_for'
       and p.prosecdef and p.provolatile = 's' and p.proconfig::text like '%search_path%'
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)),
  'can_enter_strokes_for is a stable definer with a locked search_path, for authenticated only');

-- ═════════════════════════════════════════════════════════════════════════════
-- Allowed: strokes for the others in the group
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.sw_keeper());

select ok(torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_mate(), 2),
  'withdrew themselves, same flight: a new stroke is taken');
select ok(torny_rls.sw_update(torny_rls.sw_gf(), torny_rls.sw_mate(), 1),
  'withdrew themselves, same flight: a stroke can be corrected');
select ok(torny_rls.sw_insert(torny_rls.sw_gs(), torny_rls.sw_mate(), 2),
  'no flights, four active players: a new stroke is taken');
select ok(torny_rls.sw_update(torny_rls.sw_gs(), torny_rls.sw_mate(), 1),
  'no flights, four active players: a stroke can be corrected');

select is(torny_rls.sw_rpc(torny_rls.sw_mate2(), 2, 5), 5, 'the sync rpc takes a new stroke');
select is(torny_rls.sw_rpc(torny_rls.sw_mate2(), 1, 6), 6, 'the sync rpc takes a corrected stroke');

select torny_rls.as_service();
select is(
  (select array_agg(distinct entered_by) from public.scores
    where game_id = torny_rls.sw_gf() and user_id in (torny_rls.sw_mate(), torny_rls.sw_mate2())),
  array[torny_rls.sw_keeper()], 'the strokes carry the name of the one who entered them');

-- ═════════════════════════════════════════════════════════════════════════════
-- Refused: every other row
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.sw_keeper());

select ok(not torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_keeper(), 2), 'own row: no new stroke');
select ok(not torny_rls.sw_update(torny_rls.sw_gf(), torny_rls.sw_keeper(), 1), 'own row: no correction');
select ok(not torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_other(), 2), 'another flight: no new stroke');
select ok(not torny_rls.sw_update(torny_rls.sw_gf(), torny_rls.sw_other(), 1), 'another flight: no correction');
select ok(not torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_gone(), 2), 'another withdrawn player: no new stroke');
select ok(not torny_rls.sw_update(torny_rls.sw_gf(), torny_rls.sw_gone(), 1), 'another withdrawn player: no correction');
select ok(not torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_delivered(), 2), 'delivered card: no new stroke');
select ok(not torny_rls.sw_update(torny_rls.sw_gf(), torny_rls.sw_delivered(), 1), 'delivered card: no correction');
select ok(not torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_mate(), 3, torny_rls.sw_mate2()),
  'a stroke cannot be entered in someone else''s name');

-- ═════════════════════════════════════════════════════════════════════════════
-- Refused: cards and side contests
-- ═════════════════════════════════════════════════════════════════════════════
select ok(not torny_rls.sw_card('deliver', torny_rls.sw_mate()), 'cannot deliver a card for the others');
select ok(not torny_rls.sw_card('approve', torny_rls.sw_delivered()), 'cannot approve a card');
select ok(not torny_rls.sw_card('reopen', torny_rls.sw_delivered()), 'cannot reopen a card');
select is(public.record_side_claim(torny_rls.sw_gf(), 'closest_to_pin', 7, torny_rls.sw_mate(), 2.5),
  'not_player', 'cannot register closest to pin');
select ok(not public.can_score_for(torny_rls.sw_gf(), torny_rls.sw_mate()),
  'can_score_for still takes an active player');

-- The signed-out phone below only reaches the insert policy: it cannot see the row
-- an update would need. The roles are therefore read from the catalog.
select is(
  (select array_agg(distinct roles::text) from pg_policies
    where schemaname = 'public' and tablename = 'scores'
      and policyname in ('scores insert by flight', 'scores update by flight')),
  array['{authenticated}'], 'both flight policies apply to signed-in users only');

-- ═════════════════════════════════════════════════════════════════════════════
-- Withdrawn by the organiser: the same rule
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_service();
update public.game_players set withdrawn_by_user_id = torny_rls.admin_id()
 where user_id = torny_rls.sw_keeper() and game_id in (torny_rls.sw_gf(), torny_rls.sw_gs());
select torny_rls.as_user(torny_rls.sw_keeper());

select ok(torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_mate(), 4)
          and torny_rls.sw_update(torny_rls.sw_gf(), torny_rls.sw_mate(), 4),
  'withdrawn by the organiser: strokes for the group are taken');
select ok(not torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_keeper(), 4)
          and not torny_rls.sw_update(torny_rls.sw_gf(), torny_rls.sw_keeper(), 1),
  'withdrawn by the organiser: own row stays locked');

-- ═════════════════════════════════════════════════════════════════════════════
-- Someone outside the round, signed in or not
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.sw_out());
select ok(not torny_rls.sw_insert(torny_rls.sw_gs(), torny_rls.sw_mate(), 5)
          and not torny_rls.sw_update(torny_rls.sw_gs(), torny_rls.sw_mate(), 1),
  'not in the round: no strokes for the players');
select ok(not torny_rls.sw_insert(torny_rls.sw_gs(), torny_rls.sw_out(), 5),
  'not in the round: no strokes for themselves');

-- The sync queue keeps a stroke refused by row-level security and gives up one
-- refused with «permission denied», so the text is part of the contract.
select set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('role', 'anon', true);
select throws_ok(
  $$ select public.upsert_score_if_newer(
       p_game_id => torny_rls.sw_gf(), p_user_id => torny_rls.sw_mate(), p_hole_number => 6,
       p_strokes => 5, p_entered_by => torny_rls.sw_mate(), p_client_updated_at => now(), p_putts => 2) $$,
  '42501', 'new row violates row-level security policy for table "scores"',
  'signed out: refused by row-level security, not by a missing privilege');

-- ═════════════════════════════════════════════════════════════════════════════
-- No flights and five active players: no longer one group
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_service();
insert into public.game_players (game_id, user_id, team_number, flight_number)
  values (torny_rls.sw_gs(), torny_rls.sw_other3(), null, null);
select torny_rls.as_user(torny_rls.sw_keeper());
select ok(not torny_rls.sw_insert(torny_rls.sw_gs(), torny_rls.sw_mate(), 6)
          and not torny_rls.sw_update(torny_rls.sw_gs(), torny_rls.sw_mate(), 1),
  'no flights, five active players: refused');

-- ═════════════════════════════════════════════════════════════════════════════
-- Active player: the same actions go through (the fixture allows them)
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.sw_mate2());
select ok(torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_mate(), 8)
          and torny_rls.sw_update(torny_rls.sw_gf(), torny_rls.sw_mate(), 8),
  'control: an active flight-mate enters and corrects strokes');
select ok(torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_mate2(), 8), 'control: and their own');
select is(public.record_side_claim(torny_rls.sw_gf(), 'closest_to_pin', 7, torny_rls.sw_mate(), 2.5),
  'ok', 'control: an active flight-mate registers closest to pin');
select ok(torny_rls.sw_card('approve', torny_rls.sw_delivered()), 'control: an active flight-mate approves a card');
select ok(torny_rls.sw_card('deliver', torny_rls.sw_mate()), 'control: an active flight-mate delivers a card');
-- A card that waits. An approved one is opened by the organiser (0287).
select ok(torny_rls.sw_card('reopen', torny_rls.sw_mate()), 'control: an active flight-mate reopens a card');

-- ═════════════════════════════════════════════════════════════════════════════
-- The round is over
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_service();
update public.games set status = 'finished', ended_at = now() where id = torny_rls.sw_gf();
select torny_rls.as_user(torny_rls.sw_keeper());
select ok(not torny_rls.sw_insert(torny_rls.sw_gf(), torny_rls.sw_mate2(), 9), 'finished round: no new stroke');
select ok(not torny_rls.sw_update(torny_rls.sw_gf(), torny_rls.sw_mate2(), 1), 'finished round: no correction');

select * from finish();
rollback;
