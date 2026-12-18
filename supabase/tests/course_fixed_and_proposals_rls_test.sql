-- supabase/tests/course_fixed_and_proposals_rls_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- #3104 (0265): the hostile-request rig for fixed courses and course change
-- proposals.
--
-- K = active_id (Kari, a player), O = flightmate_id (Ola, another player),
-- A = admin_id. Courses seeded here:
--   C1  typed in by K, not fixed          C2  typed in by K, fixed
--   C3  typed in by O, not fixed          C4  typed in by O, fixed
--   C5  creator deleted (null), not fixed C6  typed in by K, not fixed
--
-- B1 rows: can_edit_course_directly() on the cases in
-- lib/courses/__fixtures__/courseEditCases.json. Each description is
-- 'B1 <case>: <direct|propose>', and lib/courses/courseAccess.test.ts checks
-- that every case of the fixture is here with the same answer.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(41);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

create or replace function torny_rls.c(p_n int) returns uuid
  language sql immutable as $$
    select ('00000000-0000-4000-a000-0000000031c' || p_n::text)::uuid
  $$;
create or replace function torny_rls.tee(p_n int) returns uuid
  language sql immutable as $$
    select ('00000000-0000-4000-a000-0000000031e' || p_n::text)::uuid
  $$;

insert into public.courses (id, name, created_by, fixed_at) values
  (torny_rls.c(1), 'Kari ufast', torny_rls.active_id(), null),
  (torny_rls.c(2), 'Kari fast', torny_rls.active_id(), now()),
  (torny_rls.c(3), 'Ola ufast', torny_rls.flightmate_id(), null),
  (torny_rls.c(4), 'Ola fast', torny_rls.flightmate_id(), now()),
  (torny_rls.c(5), 'Uten eier', null, null),
  (torny_rls.c(6), 'Kari ny', torny_rls.active_id(), null);

insert into public.course_holes (course_id, hole_number, stroke_index, par_mens, par_ladies, par_juniors)
  select torny_rls.c(n), h, h, 4, 4, 4
  from generate_series(1, 6) as n, generate_series(1, 18) as h;

insert into public.tee_boxes (id, course_id, name, slope_mens, course_rating_mens, par_total_mens)
  select torny_rls.tee(n), torny_rls.c(n), 'Gul', 120, 70.0, 72
  from generate_series(1, 6) as n;

-- ── Probes (rolled back with the transaction) ───────────────────────────────

create or replace function torny_rls.patch_course_name(p_course uuid) returns int
  language plpgsql as $$
  declare v_rows int;
  begin
    update public.courses set name = name || ' x' where id = p_course;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.patch_holes(p_course uuid) returns int
  language plpgsql as $$
  declare v_rows int;
  begin
    update public.course_holes set par_mens = 5 where course_id = p_course;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.patch_tees(p_course uuid) returns int
  language plpgsql as $$
  declare v_rows int;
  begin
    update public.tee_boxes set slope_mens = 130 where course_id = p_course;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.delete_tees(p_course uuid) returns int
  language plpgsql as $$
  declare v_rows int;
  begin
    delete from public.tee_boxes where course_id = p_course;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.try_insert_tee(p_course uuid) returns boolean
  language plpgsql as $$
  begin
    insert into public.tee_boxes (course_id, name, slope_ladies, course_rating_ladies, par_total_ladies)
      values (p_course, 'Rød', 126, 71.4, 72);
    return true;
  exception when insufficient_privilege then return false;
  end;
  $$;

create or replace function torny_rls.try_set_fixed(p_course uuid) returns int
  language plpgsql as $$
  declare v_rows int;
  begin
    update public.courses set fixed_at = now() where id = p_course;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.try_move_creator(p_course uuid, p_to uuid) returns int
  language plpgsql as $$
  declare v_rows int;
  begin
    update public.courses set created_by = p_to where id = p_course;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.try_insert_fixed_course() returns boolean
  language plpgsql as $$
  begin
    insert into public.courses (name, created_by, fixed_at, fixed_by)
      values ('Falsk fast', auth.uid(), now(), torny_rls.admin_id());
    return true;
  exception when insufficient_privilege then return false;
  end;
  $$;

-- The whole course as a proposal makes it: 18 par-4 holes, one new tee.
create or replace function torny_rls.proposal_payload(p_name text) returns jsonb
  language sql as $$
    select jsonb_build_object(
      'name', p_name,
      'nineHoles', false,
      'holes', (select jsonb_agg(jsonb_build_object(
          'hole_number', h, 'par_mens', 4, 'par_ladies', 4, 'par_juniors', 4,
          'stroke_index', h) order by h)
        from generate_series(1, 18) as h),
      'teeBoxes', jsonb_build_array(jsonb_build_object(
          'id', null, 'name', 'Rød', 'color', 'red', 'length_meters', null,
          'slope_mens', null, 'course_rating_mens', null, 'par_total_mens', null,
          'slope_ladies', 126, 'course_rating_ladies', 71.4, 'par_total_ladies', 72,
          'slope_juniors', null, 'course_rating_juniors', null, 'par_total_juniors', null))
    )
  $$;

create or replace function torny_rls.try_propose(p_course uuid, p_name text) returns uuid
  language plpgsql as $$
  declare v_id uuid;
  begin
    insert into public.course_change_proposals (course_id, payload, proposed_by, status)
      values (p_course, torny_rls.proposal_payload(p_name), torny_rls.admin_id(), 'approved')
      returning id into v_id;
    return v_id;
  exception when insufficient_privilege or unique_violation or check_violation then return null;
  end;
  $$;

create or replace function torny_rls.try_self_approve() returns int
  language plpgsql as $$
  declare v_rows int;
  begin
    update public.course_change_proposals set status = 'approved', decided_at = now();
    get diagnostics v_rows = row_count;
    return v_rows;
  exception when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.count_proposals() returns int
  language sql as $$ select count(*)::int from public.course_change_proposals $$;

create or replace function torny_rls.delete_own_proposals() returns int
  language plpgsql as $$
  declare v_rows int;
  begin
    delete from public.course_change_proposals;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.rpc_error(p_sql text) returns text
  language plpgsql as $$
  begin
    execute p_sql;
    return null;
  exception when others then return sqlerrm;
  end;
  $$;

-- ── B1: the rule, the same rows as courseEditCases.json ─────────────────────

select torny_rls.as_user(torny_rls.admin_id());
select is(public.can_edit_course_directly(torny_rls.c(3)), true, 'B1 admin_on_unfixed_foreign: direct');
select is(public.can_edit_course_directly(torny_rls.c(4)), true, 'B1 admin_on_fixed_foreign: direct');
select is(public.can_edit_course_directly(torny_rls.c(5)), true, 'B1 admin_on_orphan: direct');

select torny_rls.as_user(torny_rls.active_id());
select is(public.can_edit_course_directly(torny_rls.c(1)), true, 'B1 creator_on_unfixed: direct');
select is(public.can_edit_course_directly(torny_rls.c(2)), false, 'B1 creator_on_fixed: propose');
select is(public.can_edit_course_directly(torny_rls.c(3)), false, 'B1 other_on_unfixed: propose');
select is(public.can_edit_course_directly(torny_rls.c(4)), false, 'B1 other_on_fixed: propose');
select is(public.can_edit_course_directly(torny_rls.c(5)), false, 'B1 other_on_orphan: propose');

-- ── The creator on an unfixed course writes; nobody else does ───────────────

select is(torny_rls.patch_course_name(torny_rls.c(1)), 1, '9. K renames her unfixed course');
select is(torny_rls.patch_holes(torny_rls.c(1)), 18, '10. K changes the holes of her unfixed course');
select is(torny_rls.patch_tees(torny_rls.c(1)), 1, '11. K changes the tee of her unfixed course');
select ok(torny_rls.try_insert_tee(torny_rls.c(1)), '12. K adds a tee to her unfixed course');

select is(torny_rls.patch_course_name(torny_rls.c(2)), 0, '13. K cannot rename her fixed course');
select is(torny_rls.patch_holes(torny_rls.c(2)), 0, '14. K cannot change the holes of her fixed course');
select is(torny_rls.patch_tees(torny_rls.c(2)), 0, '15. K cannot change the tee of her fixed course');
select ok(not torny_rls.try_insert_tee(torny_rls.c(2)), '16. K cannot add a tee to her fixed course');

select is(torny_rls.patch_course_name(torny_rls.c(3)), 0, '17. K cannot rename O''s unfixed course');
select is(torny_rls.delete_tees(torny_rls.c(3)), 0, '18. K cannot delete the tee of O''s unfixed course');
select is(torny_rls.patch_course_name(torny_rls.c(5)), 0, '19. K cannot rename a course whose creator is gone');
select is(torny_rls.patch_course_name(torny_rls.c(4)), 0, '19b. K cannot rename O''s fixed course');
select is(torny_rls.patch_tees(torny_rls.c(4)), 0, '19c. K cannot change the tee of O''s fixed course');

-- ── Only an admin sets fixed_at / fixed_by or moves created_by ──────────────

select is(torny_rls.try_set_fixed(torny_rls.c(1)), -1, '20. K cannot set fixed_at herself');
select is(torny_rls.try_move_creator(torny_rls.c(1), torny_rls.flightmate_id()), -1,
  '21. K cannot hand her course to someone else');
select ok(not torny_rls.try_insert_fixed_course(), '22. K cannot insert a course that is already fixed');

-- ── A round by someone else fixes the course by itself ──────────────────────

select torny_rls.as_service();
insert into public.games (name, course_id, tee_box_id, status, game_mode, created_by, started_at)
  values ('Runde på K sin', torny_rls.c(1), torny_rls.tee(1), 'active', 'solo_strokeplay', torny_rls.flightmate_id(), now());
insert into public.games (name, course_id, tee_box_id, status, game_mode, created_by, started_at)
  values ('K sin egen runde', torny_rls.c(6), torny_rls.tee(6), 'active', 'solo_strokeplay', torny_rls.active_id(), now());

select ok(
  (select fixed_at is not null and fixed_by is null from public.courses where id = torny_rls.c(1)),
  '23. a round by O on K''s course fixes it, with no admin in fixed_by'
);
select ok(
  (select fixed_at is null from public.courses where id = torny_rls.c(6)),
  '24. a round by K herself leaves her course unfixed'
);

select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.patch_course_name(torny_rls.c(1)), 0, '25. after O''s round, K cannot rename the course');

-- ── Proposals ───────────────────────────────────────────────────────────────

select ok(torny_rls.try_propose(torny_rls.c(3), 'Ola ufast GK') is not null, '26. K proposes a change to O''s course');

select torny_rls.as_service();
select ok(
  (select proposed_by = torny_rls.active_id() and status = 'pending' and decided_at is null
     from public.course_change_proposals where course_id = torny_rls.c(3)),
  '27. the proposal is stamped as K''s and pending, whatever she sent'
);

select torny_rls.as_user(torny_rls.active_id());
select ok(torny_rls.try_propose(torny_rls.c(3), 'Igjen') is null, '28. one pending proposal per player and course');
select ok(torny_rls.try_propose(torny_rls.c(6), 'Kari ny GK') is null,
  '29. K cannot propose on a course she edits directly');
select is(torny_rls.try_self_approve(), 0, '30. K cannot set her proposal to approved');
select is(torny_rls.count_proposals(), 1, '31. K sees her own proposal');
select is(torny_rls.rpc_error(format('select public.approve_course_proposal(%L, %L, %L)',
    (select id from public.course_change_proposals limit 1), '[]', '[]')),
  'forbidden', '32. K cannot approve a proposal');
select is(torny_rls.rpc_error(format('select public.fix_course(%L)', torny_rls.c(6))),
  'forbidden', '33. K cannot take a course in as fixed');

select torny_rls.as_user(torny_rls.flightmate_id());
select is(torny_rls.count_proposals(), 0, '34. O does not see K''s proposal on his course');

select torny_rls.as_user(torny_rls.admin_id());
select is(
  public.approve_course_proposal(
    (select id from public.course_change_proposals where course_id = torny_rls.c(3)),
    jsonb_build_array(torny_rls.tee(3)::text), '[]'::jsonb),
  torny_rls.c(3),
  '35. the admin approves'
);

select torny_rls.as_service();
select ok(
  (select c.name = 'Ola ufast GK'
      and exists (select 1 from public.tee_boxes t where t.course_id = c.id and t.name = 'Rød' and t.slope_ladies = 126)
      and not exists (select 1 from public.tee_boxes t where t.id = torny_rls.tee(3))
      and p.status = 'approved' and p.decided_by = torny_rls.admin_id()
     from public.courses c
     join public.course_change_proposals p on p.course_id = c.id
     where c.id = torny_rls.c(3)),
  '36. the course is as proposed, and the proposal is approved by the admin'
);

select torny_rls.as_user(torny_rls.admin_id());
select is(torny_rls.rpc_error(format('select public.reject_course_proposal(%L)',
    (select id from public.course_change_proposals where course_id = torny_rls.c(3)))),
  'proposal_not_pending', '37. a decided proposal cannot be decided again');
-- Two statements: a subquery in the same statement reads the row as it was
-- before fix_course ran.
select public.fix_course(torny_rls.c(6));
select ok((select fixed_at is not null and fixed_by = torny_rls.admin_id()
     from public.courses where id = torny_rls.c(6)),
  '38. the admin takes K''s course in as fixed');

select torny_rls.as_user(torny_rls.active_id());
select ok(torny_rls.try_propose(torny_rls.c(4), 'Ola fast GK') is not null
    and torny_rls.delete_own_proposals() = 1,
  '39. K replaces a pending proposal by deleting it');

select * from finish();
rollback;
