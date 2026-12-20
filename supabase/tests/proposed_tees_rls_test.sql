-- supabase/tests/proposed_tees_rls_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- #3104 (0268, owner 19.12): a tee proposed in the wizard is a real row the
-- proposer's round can use at once; the admin's approval makes it everyone's.
--
-- K = active_id (Kari), O = flightmate_id (Ola), W = withdrawn_id (a third
-- player), X = outsider_id (in no round), A = admin_id. Courses:
--   C1  typed in by A, fixed, one ordinary tee (Gul)
--   C2  typed in by K, not fixed (K edits it directly), one ordinary tee
--
-- Who sees a proposed tee: the proposer, an admin, the organiser and players
-- of a round that uses it (as the round's tee, or one player's own tee). Not
-- a stranger, not anon. Only our own code sets proposed_at / proposed_by.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(32);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

create or replace function torny_rls.c(p_n int) returns uuid
  language sql immutable as $$
    select ('00000000-0000-4000-a000-0000000032c' || p_n::text)::uuid
  $$;
create or replace function torny_rls.tee(p_n int) returns uuid
  language sql immutable as $$
    select ('00000000-0000-4000-a000-0000000032e' || p_n::text)::uuid
  $$;
create or replace function torny_rls.g(p_n int) returns uuid
  language sql immutable as $$
    select ('00000000-0000-4000-a000-0000000032a' || p_n::text)::uuid
  $$;

insert into public.courses (id, name, created_by, fixed_at, fixed_by) values
  (torny_rls.c(1), 'Fast bane', torny_rls.admin_id(), now(), torny_rls.admin_id()),
  (torny_rls.c(2), 'Kari ufast', torny_rls.active_id(), null, null);

insert into public.course_holes (course_id, hole_number, stroke_index, par_mens, par_ladies, par_juniors)
  select torny_rls.c(n), h, h, 4, 4, 4
  from generate_series(1, 2) as n, generate_series(1, 18) as h;

insert into public.tee_boxes (id, course_id, name, slope_mens, course_rating_mens, par_total_mens)
  select torny_rls.tee(n), torny_rls.c(n), 'Gul', 120, 70.0, 72
  from generate_series(1, 2) as n;

-- ── Probes (rolled back with the transaction) ───────────────────────────────

-- The whole course as the wizard sends it: 18 par-4 holes, the ordinary tee
-- Gul (by id), and the tees in p_extra.
create or replace function torny_rls.payload(p_extra jsonb) returns jsonb
  language sql as $$
    select jsonb_build_object(
      'name', 'Fast bane',
      'nineHoles', false,
      'holes', (select jsonb_agg(jsonb_build_object(
          'hole_number', h, 'par_mens', 4, 'par_ladies', 4, 'par_juniors', 4,
          'stroke_index', h) order by h)
        from generate_series(1, 18) as h),
      'teeBoxes', jsonb_build_array(jsonb_build_object(
          'id', torny_rls.tee(1)::text, 'name', 'Gul', 'color', 'yellow', 'length_meters', null,
          'slope_mens', 120, 'course_rating_mens', 70.0, 'par_total_mens', 72,
          'slope_ladies', null, 'course_rating_ladies', null, 'par_total_ladies', null,
          'slope_juniors', null, 'course_rating_juniors', null, 'par_total_juniors', null)) || p_extra
    )
  $$;

create or replace function torny_rls.new_tee(p_name text) returns jsonb
  language sql as $$
    select jsonb_build_object(
      'id', null, 'name', p_name, 'color', null, 'length_meters', null,
      'slope_mens', null, 'course_rating_mens', null, 'par_total_mens', null,
      'slope_ladies', 126, 'course_rating_ladies', 71.4, 'par_total_ladies', 72,
      'slope_juniors', null, 'course_rating_juniors', null, 'par_total_juniors', null)
  $$;

create or replace function torny_rls.sees_tee(p_tee uuid) returns boolean
  language sql as $$ select exists (select 1 from public.tee_boxes where id = p_tee) $$;

create or replace function torny_rls.tee_named(p_name text) returns uuid
  language sql as $$
    select id from public.tee_boxes where course_id = torny_rls.c(1) and name = p_name
  $$;

create or replace function torny_rls.pending_tee_ids(p_user uuid) returns text[]
  language sql as $$
    select coalesce(array_agg(t.tee ->> 'id' order by t.tee ->> 'name'), '{}')
    from public.course_change_proposals p,
      jsonb_array_elements(p.payload -> 'teeBoxes') as t(tee)
    where p.course_id = torny_rls.c(1) and p.proposed_by = p_user and p.status = 'pending'
  $$;

create or replace function torny_rls.as_anon() returns void
  language plpgsql as $$
  begin
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  end;
  $$;

create or replace function torny_rls.patch_proposed_at(p_tee uuid, p_value timestamptz) returns int
  language plpgsql as $$
  declare v_rows int;
  begin
    update public.tee_boxes set proposed_at = p_value where id = p_tee;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.try_insert_proposed_tee(p_course uuid, p_for uuid) returns boolean
  language plpgsql as $$
  begin
    insert into public.tee_boxes (course_id, name, slope_ladies, course_rating_ladies, par_total_ladies,
                                  proposed_at, proposed_by)
      values (p_course, 'Falsk', 126, 71.4, 72, now(), p_for);
    return true;
  exception when insufficient_privilege then return false;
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

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- ── K proposes a tee on a fixed course: a real, proposed row ────────────────

select torny_rls.as_user(torny_rls.active_id());
select is(
  jsonb_array_length(public.propose_course_change(torny_rls.c(1),
    torny_rls.payload(jsonb_build_array(torny_rls.new_tee('Rød')))) -> 'tee_ids'),
  1, '1. K proposes Rød: one new tee id comes back');

select torny_rls.as_service();
select ok(
  (select proposed_at is not null and proposed_by = torny_rls.active_id() and slope_ladies = 126
     from public.tee_boxes where id = torny_rls.tee_named('Rød')),
  '2. Rød is a tee row, proposed by K');
select is(torny_rls.pending_tee_ids(torny_rls.active_id()),
  array[torny_rls.tee(1)::text, torny_rls.tee_named('Rød')::text],
  '3. the proposal names Rød by its id: approval has nothing to copy');

-- ── Who sees it before any round uses it ────────────────────────────────────

select torny_rls.as_service();
create temporary table rod (id uuid) on commit drop;
insert into rod select torny_rls.tee_named('Rød');
grant select on rod to authenticated, anon;

select torny_rls.as_user(torny_rls.active_id());
select ok(torny_rls.sees_tee((select id from rod)), '4. K sees the tee she proposed');
select torny_rls.as_user(torny_rls.admin_id());
select ok(torny_rls.sees_tee((select id from rod)), '5. an admin sees it');
select torny_rls.as_user(torny_rls.flightmate_id());
select ok(not torny_rls.sees_tee((select id from rod)), '6. O, in no round on it, does not see it');
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.sees_tee((select id from rod)), '7. a stranger does not see it');
select torny_rls.as_anon();
select ok(not torny_rls.sees_tee((select id from rod)), '8. anon does not see it');
select ok(torny_rls.sees_tee(torny_rls.tee(1)), '9. anon still sees the ordinary tee');

-- ── A round on the tee shows it to the round's people, nobody else ──────────

select torny_rls.as_service();
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by)
  select torny_rls.g(1), 'K sin runde', torny_rls.c(1), id, 'scheduled', 'solo_strokeplay', torny_rls.active_id()
  from rod;
insert into public.game_players (game_id, user_id, team_number, flight_number) values
  (torny_rls.g(1), torny_rls.active_id(), 1, 1),
  (torny_rls.g(1), torny_rls.flightmate_id(), 1, 1);
-- W plays a round on the ordinary tee, with Rød as his own tee (0266).
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by)
  values (torny_rls.g(2), 'Admin sin runde', torny_rls.c(1), torny_rls.tee(1), 'scheduled', 'solo_strokeplay', torny_rls.admin_id());
insert into public.game_players (game_id, user_id, team_number, flight_number, tee_box_id)
  select torny_rls.g(2), torny_rls.withdrawn_id(), 1, 1, id from rod;

select torny_rls.as_user(torny_rls.flightmate_id());
select ok(torny_rls.sees_tee((select id from rod)), '10. O, a player in K''s round on Rød, sees it');
select torny_rls.as_user(torny_rls.withdrawn_id());
select ok(torny_rls.sees_tee((select id from rod)), '11. W, whose own tee is Rød, sees it');
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.sees_tee((select id from rod)), '12. a stranger still does not see it');

-- ── Only our own code sets proposed_at / proposed_by ────────────────────────

select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.patch_proposed_at((select id from rod), null), 0,
  '13. K cannot make her tee on a fixed course ordinary (no row to write)');
select is(torny_rls.patch_proposed_at(torny_rls.tee(2), now()), -1,
  '14. K cannot mark a tee on her own course as proposed');
select ok(not torny_rls.try_insert_proposed_tee(torny_rls.c(2), torny_rls.flightmate_id()),
  '15. K cannot insert a proposed tee in O''s name');
select ok(not torny_rls.try_insert_proposed_tee(torny_rls.c(2), torny_rls.active_id()),
  '16. K cannot insert a proposed tee in her own name either');
select is(torny_rls.rpc_error(format('select public.propose_course_change(%L, %L)',
    torny_rls.c(2), torny_rls.payload('[]'::jsonb))),
  'direct_edit', '17. K has nothing to propose on a course she edits directly');
select torny_rls.as_anon();
select ok(torny_rls.rpc_error(format('select public.propose_course_change(%L, %L)',
    torny_rls.c(1), torny_rls.payload('[]'::jsonb))) like 'permission denied%',
  '18. anon cannot propose');

-- ── A second «Legg til tee» keeps the first tee ─────────────────────────────

select torny_rls.as_user(torny_rls.active_id());
-- The form only has the ordinary tees: Rød is not in it.
select public.propose_course_change(torny_rls.c(1),
  torny_rls.payload(jsonb_build_array(torny_rls.new_tee('Blå'))));

select torny_rls.as_service();
select is(torny_rls.pending_tee_ids(torny_rls.active_id()),
  array[torny_rls.tee_named('Blå')::text, torny_rls.tee(1)::text, (select id::text from rod)],
  '19. K has one pending proposal, with Blå and Rød both in it');
select ok(
  (select g.tee_box_id = rod.id and t.proposed_at is not null
     from public.games g, rod join public.tee_boxes t on t.id = rod.id
     where g.id = torny_rls.g(1)),
  '20. the round still plays Rød, still proposed');

-- ── O cannot carry K's tee in his own proposal ──────────────────────────────

select torny_rls.as_user(torny_rls.flightmate_id());
select public.propose_course_change(torny_rls.c(1),
  torny_rls.payload((select jsonb_build_array(jsonb_set(torny_rls.new_tee('Rød'), '{id}', to_jsonb(id::text))) from rod)));
select torny_rls.as_service();
select is(torny_rls.pending_tee_ids(torny_rls.flightmate_id()), array[torny_rls.tee(1)::text],
  '21. a tee someone else proposed is dropped from O''s proposal');

-- ── Approval: the same row becomes everyone's ───────────────────────────────

select torny_rls.as_user(torny_rls.admin_id());
select is(
  public.approve_course_proposal(
    (select id from public.course_change_proposals
      where course_id = torny_rls.c(1) and proposed_by = torny_rls.active_id() and status = 'pending'),
    '[]'::jsonb, '[]'::jsonb),
  torny_rls.c(1), '22. the admin approves K''s proposal');

select torny_rls.as_service();
select ok(
  (select proposed_at is null from public.tee_boxes where id = (select id from rod))
    and (select proposed_at is null from public.tee_boxes where id = torny_rls.tee_named('Blå')),
  '23. Rød and Blå are ordinary tees now');
select is(
  (select count(*)::int from public.tee_boxes where course_id = torny_rls.c(1) and name = 'Rød'),
  1, '24. approval made no copy of Rød');
select torny_rls.as_user(torny_rls.outsider_id());
select ok(torny_rls.sees_tee((select id from rod)), '25. a stranger sees Rød after approval');

-- ── Rejection: the tee stays proposed, nobody else gets it ──────────────────

select torny_rls.as_user(torny_rls.active_id());
select public.propose_course_change(torny_rls.c(1),
  torny_rls.payload(jsonb_build_array(torny_rls.new_tee('Hvit'))));
select torny_rls.as_service();
create temporary table hvit (id uuid) on commit drop;
insert into hvit select torny_rls.tee_named('Hvit');
grant select on hvit to authenticated, anon;
-- K plays a round on Hvit with O before the admin decides.
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by)
  select torny_rls.g(3), 'K sin runde på Hvit', torny_rls.c(1), id, 'scheduled', 'solo_strokeplay', torny_rls.active_id()
  from hvit;
insert into public.game_players (game_id, user_id, team_number, flight_number) values
  (torny_rls.g(3), torny_rls.active_id(), 1, 1),
  (torny_rls.g(3), torny_rls.flightmate_id(), 1, 1);
select torny_rls.as_user(torny_rls.admin_id());
select public.reject_course_proposal(
  (select id from public.course_change_proposals
    where course_id = torny_rls.c(1) and proposed_by = torny_rls.active_id() and status = 'pending'));

select torny_rls.as_service();
select ok((select proposed_at is not null from public.tee_boxes where id = (select id from hvit)),
  '26. a rejected tee stays proposed');
select torny_rls.as_user(torny_rls.active_id());
select ok(torny_rls.sees_tee((select id from hvit)), '27. K still sees her rejected tee');
select torny_rls.as_user(torny_rls.outsider_id());
select ok(not torny_rls.sees_tee((select id from hvit)), '28. a stranger does not');
select torny_rls.as_service();
select ok((select g.tee_box_id = hvit.id from public.games g, hvit where g.id = torny_rls.g(3)),
  '28b. the round keeps the rejected tee');
select torny_rls.as_user(torny_rls.flightmate_id());
select ok(torny_rls.sees_tee((select id from hvit)), '28c. O, a player in that round, still sees it');

-- ── Approval never publishes a tee someone else proposed ────────────────────

-- O's proposal from step 21 is still pending. Put K's rejected Hvit in it, as
-- a hostile client could have stored it before 0268 (insert own, 0265).
select torny_rls.as_service();
update public.course_change_proposals
  set payload = torny_rls.payload((select jsonb_build_array(jsonb_set(torny_rls.new_tee('Hvit'), '{id}', to_jsonb(id::text))) from hvit))
  where course_id = torny_rls.c(1) and proposed_by = torny_rls.flightmate_id() and status = 'pending';
select torny_rls.as_user(torny_rls.admin_id());
select public.approve_course_proposal(
  (select id from public.course_change_proposals
    where course_id = torny_rls.c(1) and proposed_by = torny_rls.flightmate_id() and status = 'pending'),
  '[]'::jsonb, '[]'::jsonb);
select torny_rls.as_service();
select ok((select proposed_at is not null and slope_ladies = 126 from public.tee_boxes where id = (select id from hvit)),
  '29. approving O''s proposal leaves K''s Hvit proposed and unchanged');
select is(
  (select count(*)::int from public.course_change_proposals
    where course_id = torny_rls.c(1) and proposed_by = torny_rls.flightmate_id() and status = 'approved'),
  1, '30. O''s proposal is approved');

select * from finish();
rollback;
