-- supabase/tests/game_players_tee_box_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 0266 (#3105): game_players.tee_box_id — one player's own tee. The
-- tee belongs to the round's course, and a signed-in non-admin never changes
-- it once the round has started. Every case is a direct request, past the
-- screens.
--
--    1  the organiser gives a player another tee on the course while scheduled
--    2  the organiser sends the player back to the round's tee (null)
--    3  a player does not pick their own tee while scheduled          → 42501
--    4  another rostered player does not set someone else's tee      → 42501
--    5  a tee from another course is refused, organiser              → 23514
--    6  a tee from another course is refused, the service role too   → 23514
--    7  a player does not change their own tee in a round in progress → 42501
--    8  the organiser does not change a player's tee in progress     → 42501
--    9  the organiser does not clear a player's tee in a finished round → 42501
--   10  the organiser does not insert a roster row with a tee after the start → 42501
--   11  the service role changes it in a round in progress (the system)
--   12  the organiser, owning the course, deletes a tee one player uses in a
--       started round: the FK's set-null cascade is refused             → 42501
--   13  a course owner who is not the organiser deletes a tee one player uses
--       in a round not started yet: refused too                         → 42501
--   14  the organiser deletes a tee one player uses in a round not started
--       yet: the delete goes through …
--   15  … and the player is back on the round's tee
--   (lib/courses/teeRemovalPlan.ts archives a tee a player uses instead of
--   deleting it, so a course save never reaches 12–14.)
--
-- Run via:  supabase test db   (see supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

\ir fixtures/rls_helpers.psql

-- ── Fixtures ─────────────────────────────────────────────────────────────────
-- Rounds created by active_id, a plain player, with active_id and the
-- flightmate on the roster. A second tee on the seed course ('Red') and a tee
-- on another course.
select torny_rls.as_service();
select torny_rls.seed_active_game();

create or replace function torny_rls.tb_scheduled()    returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008a1'::uuid $$;
create or replace function torny_rls.tb_active()       returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008a2'::uuid $$;
create or replace function torny_rls.tb_finished()     returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008a3'::uuid $$;
create or replace function torny_rls.tb_red()          returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008b1'::uuid $$;
create or replace function torny_rls.tb_other_course() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008c0'::uuid $$;
create or replace function torny_rls.tb_other_tee()    returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008c1'::uuid $$;

insert into public.tee_boxes (id, course_id, name, slope_mens, course_rating_mens, par_total_mens)
  values (torny_rls.tb_red(), torny_rls.course_id(), 'Red', 112, 64.6, 72);

insert into public.courses (id, name, created_by)
  values (torny_rls.tb_other_course(), 'RLS Other Course', torny_rls.admin_id());
insert into public.course_holes (course_id, hole_number, stroke_index, par_mens, par_ladies, par_juniors)
  select torny_rls.tb_other_course(), h, h, 4, 4, 4 from generate_series(1, 18) as h;
insert into public.tee_boxes (id, course_id, name, slope_mens, course_rating_mens, par_total_mens)
  values (torny_rls.tb_other_tee(), torny_rls.tb_other_course(), 'Elsewhere', 125, 70.1, 72);

insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, started_at) values
  (torny_rls.tb_scheduled(), 'TB scheduled', torny_rls.course_id(), torny_rls.tee_box_id(), 'scheduled', 'stableford', torny_rls.active_id(), null),
  (torny_rls.tb_active(),    'TB active',    torny_rls.course_id(), torny_rls.tee_box_id(), 'active',    'stableford', torny_rls.active_id(), now()),
  (torny_rls.tb_finished(),  'TB finished',  torny_rls.course_id(), torny_rls.tee_box_id(), 'finished',  'stableford', torny_rls.active_id(), now());

insert into public.game_players (game_id, user_id, team_number, flight_number)
  select torny_rls.tb_scheduled(), u, 1, 1
    from unnest(array[torny_rls.active_id(), torny_rls.flightmate_id()]) u;
-- In the started rounds the flightmate already plays from red.
insert into public.game_players (game_id, user_id, team_number, flight_number, tee_box_id)
  select g, u, 1, 1, case when u = torny_rls.flightmate_id() then torny_rls.tb_red() end
    from unnest(array[torny_rls.tb_active(), torny_rls.tb_finished()]) g,
         unnest(array[torny_rls.active_id(), torny_rls.flightmate_id()]) u;

-- rows_of(sql): rows touched, -1 when refused with 42501, -2 with 23514.
create or replace function torny_rls.tb_rows_of(p_sql text) returns int
  language plpgsql
  as $$
  declare v_rows int;
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception
    when insufficient_privilege then return -1;
    when check_violation then return -2;
  end;
  $$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- ── While scheduled ──────────────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.active_id());
select is(
  torny_rls.tb_rows_of(format(
    'update public.game_players set tee_box_id = %L where game_id = %L and user_id = %L',
    torny_rls.tb_red(), torny_rls.tb_scheduled(), torny_rls.flightmate_id())),
  1, 'the organiser gives a player another tee on the course while the round is scheduled'
);
select is(
  torny_rls.tb_rows_of(format(
    'update public.game_players set tee_box_id = null where game_id = %L and user_id = %L',
    torny_rls.tb_scheduled(), torny_rls.flightmate_id())),
  1, 'the organiser sends the player back to the round''s tee'
);

select torny_rls.as_user(torny_rls.flightmate_id());
select is(
  torny_rls.tb_rows_of(format(
    'update public.game_players set tee_box_id = %L where game_id = %L and user_id = %L',
    torny_rls.tb_red(), torny_rls.tb_scheduled(), torny_rls.flightmate_id())),
  -1, 'a player does not pick their own tee while the round is scheduled'
);
select is(
  torny_rls.tb_rows_of(format(
    'update public.game_players set tee_box_id = %L where game_id = %L and user_id = %L',
    torny_rls.tb_red(), torny_rls.tb_scheduled(), torny_rls.active_id())),
  -1, 'another rostered player does not set someone else''s tee'
);

select torny_rls.as_user(torny_rls.active_id());
select is(
  torny_rls.tb_rows_of(format(
    'update public.game_players set tee_box_id = %L where game_id = %L and user_id = %L',
    torny_rls.tb_other_tee(), torny_rls.tb_scheduled(), torny_rls.flightmate_id())),
  -2, 'a tee from another course is refused for the organiser'
);

select torny_rls.as_service();
select is(
  torny_rls.tb_rows_of(format(
    'update public.game_players set tee_box_id = %L where game_id = %L and user_id = %L',
    torny_rls.tb_other_tee(), torny_rls.tb_scheduled(), torny_rls.flightmate_id())),
  -2, 'a tee from another course is refused for the service role too'
);

-- ── After the start: fixed ───────────────────────────────────────────────────
select torny_rls.as_user(torny_rls.flightmate_id());
select is(
  torny_rls.tb_rows_of(format(
    'update public.game_players set tee_box_id = null where game_id = %L and user_id = %L',
    torny_rls.tb_active(), torny_rls.flightmate_id())),
  -1, 'a player does not change their own tee in a round in progress'
);

select torny_rls.as_user(torny_rls.active_id());
select is(
  torny_rls.tb_rows_of(format(
    'update public.game_players set tee_box_id = %L where game_id = %L and user_id = %L',
    torny_rls.tb_red(), torny_rls.tb_active(), torny_rls.active_id())),
  -1, 'the organiser does not change a player''s tee in a round in progress'
);
select is(
  torny_rls.tb_rows_of(format(
    'update public.game_players set tee_box_id = null where game_id = %L and user_id = %L',
    torny_rls.tb_finished(), torny_rls.flightmate_id())),
  -1, 'the organiser does not clear a player''s tee in a finished round'
);

-- submitted_id shares the seed game with active_id, so the invite gate (0208)
-- lets the row through and the refusal comes from 0266.
select throws_ok(
  format($q$insert into public.game_players (game_id, user_id, team_number, flight_number, tee_box_id)
            values (%L, %L, 1, 1, %L)$q$,
         torny_rls.tb_active(), torny_rls.submitted_id(), torny_rls.tb_red()),
  '42501', null,
  'the organiser does not insert a roster row with a tee after the start'
);

-- ── The service role: the system ─────────────────────────────────────────────
select torny_rls.as_service();
select is(
  torny_rls.tb_rows_of(format(
    'update public.game_players set tee_box_id = null where game_id = %L and user_id = %L',
    torny_rls.tb_active(), torny_rls.flightmate_id())),
  1, 'the service role changes a player''s tee in a round in progress'
);

-- ── A course owner deletes a tee a player uses ──────────────────────────────
-- active_id owns an unfixed course and organises both rounds on it (0265 keeps
-- a course unfixed while every round on it is the owner's own).
create or replace function torny_rls.tb_own_course() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008d0'::uuid $$;
create or replace function torny_rls.tb_own_round()  returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008d1'::uuid $$;
create or replace function torny_rls.tb_own_red()    returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008d2'::uuid $$;
create or replace function torny_rls.tb_own_red2()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008d3'::uuid $$;
create or replace function torny_rls.tb_own_active() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008e1'::uuid $$;
create or replace function torny_rls.tb_own_sched()  returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008e2'::uuid $$;
create or replace function torny_rls.tb_mate_course() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008f0'::uuid $$;
create or replace function torny_rls.tb_mate_round()  returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008f1'::uuid $$;
create or replace function torny_rls.tb_mate_red()    returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008f2'::uuid $$;
create or replace function torny_rls.tb_mate_sched()  returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-0000000008f3'::uuid $$;
grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

insert into public.courses (id, name, created_by)
  values (torny_rls.tb_own_course(), 'RLS Own Course', torny_rls.active_id());
insert into public.course_holes (course_id, hole_number, stroke_index, par_mens, par_ladies, par_juniors)
  select torny_rls.tb_own_course(), h, h, 4, 4, 4 from generate_series(1, 18) as h;
insert into public.tee_boxes (id, course_id, name, slope_mens, course_rating_mens, par_total_mens) values
  (torny_rls.tb_own_round(), torny_rls.tb_own_course(), 'Yellow', 125, 70.1, 72),
  (torny_rls.tb_own_red(),   torny_rls.tb_own_course(), 'Red',    112, 64.6, 72),
  (torny_rls.tb_own_red2(),  torny_rls.tb_own_course(), 'Red 2',  112, 64.6, 72);
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, started_at) values
  (torny_rls.tb_own_active(), 'TB own active', torny_rls.tb_own_course(), torny_rls.tb_own_round(), 'active',    'stableford', torny_rls.active_id(), now()),
  (torny_rls.tb_own_sched(),  'TB own sched',  torny_rls.tb_own_course(), torny_rls.tb_own_round(), 'scheduled', 'stableford', torny_rls.active_id(), null);
insert into public.game_players (game_id, user_id, team_number, flight_number, tee_box_id) values
  (torny_rls.tb_own_active(), torny_rls.active_id(),     1, 1, null),
  (torny_rls.tb_own_active(), torny_rls.flightmate_id(), 1, 1, torny_rls.tb_own_red()),
  (torny_rls.tb_own_sched(),  torny_rls.active_id(),     1, 1, null),
  (torny_rls.tb_own_sched(),  torny_rls.flightmate_id(), 1, 1, torny_rls.tb_own_red2());

-- The flightmate owns a course with active_id's round on it. 0265 fixes a
-- course the moment someone else plays it; the fixture unfixes it again, so
-- the delete passes RLS and the refusal comes from 0266.
insert into public.courses (id, name, created_by)
  values (torny_rls.tb_mate_course(), 'RLS Mate Course', torny_rls.flightmate_id());
insert into public.course_holes (course_id, hole_number, stroke_index, par_mens, par_ladies, par_juniors)
  select torny_rls.tb_mate_course(), h, h, 4, 4, 4 from generate_series(1, 18) as h;
insert into public.tee_boxes (id, course_id, name, slope_mens, course_rating_mens, par_total_mens) values
  (torny_rls.tb_mate_round(), torny_rls.tb_mate_course(), 'Yellow', 125, 70.1, 72),
  (torny_rls.tb_mate_red(),   torny_rls.tb_mate_course(), 'Red',    112, 64.6, 72);
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, started_at) values
  (torny_rls.tb_mate_sched(), 'TB mate sched', torny_rls.tb_mate_course(), torny_rls.tb_mate_round(), 'scheduled', 'stableford', torny_rls.active_id(), null);
insert into public.game_players (game_id, user_id, team_number, flight_number, tee_box_id) values
  (torny_rls.tb_mate_sched(), torny_rls.active_id(),     1, 1, null),
  (torny_rls.tb_mate_sched(), torny_rls.flightmate_id(), 1, 1, torny_rls.tb_mate_red());
update public.courses set fixed_at = null, fixed_by = null where id = torny_rls.tb_mate_course();

select torny_rls.as_user(torny_rls.active_id());
select is(
  torny_rls.tb_rows_of(format('delete from public.tee_boxes where id = %L', torny_rls.tb_own_red())),
  -1, 'the organiser does not delete a tee one player uses in a started round (the cascade is refused)'
);

select torny_rls.as_user(torny_rls.flightmate_id());
select is(
  torny_rls.tb_rows_of(format('delete from public.tee_boxes where id = %L', torny_rls.tb_mate_red())),
  -1, 'a course owner who is not the organiser does not delete a tee a player uses, also before the start'
);

select torny_rls.as_user(torny_rls.active_id());
select is(
  torny_rls.tb_rows_of(format('delete from public.tee_boxes where id = %L', torny_rls.tb_own_red2())),
  1, 'the organiser deletes a tee a player uses in a round not started yet'
);

select torny_rls.as_service();
select is(
  (select tee_box_id from public.game_players
    where game_id = torny_rls.tb_own_sched() and user_id = torny_rls.flightmate_id()),
  null::uuid, 'the player is back on the round''s tee'
);

select * from finish();
rollback;
