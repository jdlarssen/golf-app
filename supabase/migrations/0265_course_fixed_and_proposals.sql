-- 0265_course_fixed_and_proposals.sql
-- =============================================================================
-- #3104 - the player who typed in a course fixes it; on a fixed course a
-- change becomes a proposal that an admin approves with one tap.
--
--   1. courses.fixed_at / fixed_by. fixed_at set = a fixed course («fast
--      bane»). fixed_by is the admin who took it in; null with fixed_at set
--      means it became fixed by itself (a round by someone else, part 3).
--      Backfill: courses typed in by an admin are fixed from created_at; a
--      course already used in a round created by someone other than the one
--      who typed it in is fixed from now().
--   2. can_edit_course_directly(course_id): admin, or the creator while the
--      course is not fixed. The one SQL home of the rule; lib/courses/
--      courseAccess.ts is its TypeScript twin, and both are tested against the
--      same table of cases (supabase/tests/course_fixed_and_proposals_rls_test
--      .sql, lib/courses/__fixtures__/courseEditCases.json).
--   3. games_fix_course_on_foreign_use: a round created on an unfixed course
--      by anyone but its creator fixes the course (owner, 18.12: «Ja, av seg
--      selv»). From then on the creator proposes like everyone else. This also
--      keeps update_course_with_layout's nine_holes_locked check honest for a
--      creator: it reads games under the caller's RLS, and the only rounds left
--      on an unfixed course are the creator's own.
--   4. guard_courses_fixed_columns: a signed-in non-admin can never set
--      fixed_at or fixed_by, nor move created_by. SECURITY INVOKER on purpose:
--      the definer functions below (and the games trigger) run as the owner,
--      so current_user tells a client request from our own code.
--   5. Creator policies on courses, course_holes and tee_boxes (update and
--      delete while unfixed). The 0070 insert-own policies on holes and tees
--      get the same condition. The admin policies (0092) are untouched.
--   6. course_change_proposals: the whole course as it should become
--      (payload = ParsedCourseForm: name, nineHoles, 18 holes, teeBoxes with
--      the ids of the tees that stay). One pending proposal per player and
--      course. The insert trigger stamps proposed_by and status.
--   7. fix_course, approve_course_proposal, reject_course_proposal: SECURITY
--      DEFINER, is_admin() first. approve runs update_course_with_layout with
--      the proposal's content and marks the proposal in the same transaction:
--      all of it lands, or none of it. The archive/hard-delete split of
--      removed tees is computed in TypeScript (lib/courses/teeRemovalPlan.ts)
--      and passed in, as for the admin's own edit.
--   8. notifications_kind_check gains 'course_change_proposed' (to every
--      admin) and 'course_change_decided' (back to the proposer).
--
-- DIRECTION: old code with this applied works unchanged. The new columns are
-- nullable, the new policies only add rights to creators of unfixed courses,
-- and the insert-own change only bites on fixed courses, where the old code
-- never inserts holes or tees as a non-admin (create_course_with_layout is
-- SECURITY DEFINER and inserts into a brand new course). Apply BEFORE the code.
-- =============================================================================

-- ── 1. fixed_at / fixed_by ───────────────────────────────────────────────────
alter table public.courses
  add column fixed_at timestamptz null,
  add column fixed_by uuid null references public.users(id) on delete set null;

comment on column public.courses.fixed_at is
  'Fast bane fra dette tidspunktet (#3104). Null = den som la inn banen kan rette den selv.';
comment on column public.courses.fixed_by is
  'Admin som tok banen inn som fast bane. Null med fixed_at satt = ble fast av seg selv (en runde av en annen).';

update public.courses c
  set fixed_at = c.created_at,
      fixed_by = c.created_by
  where exists (
    select 1 from public.users u where u.id = c.created_by and u.is_admin = true
  );

update public.courses c
  set fixed_at = now()
  where c.fixed_at is null
    and exists (
      select 1 from public.games g
      where g.course_id = c.id
        and g.created_by is distinct from c.created_by
    );

-- ── 2. The rule ──────────────────────────────────────────────────────────────
create or replace function public.can_edit_course_directly(p_course_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select public.is_admin()
    or exists (
      select 1 from public.courses c
      where c.id = p_course_id
        and c.created_by = auth.uid()
        and c.fixed_at is null
    );
$$;

revoke all on function public.can_edit_course_directly(uuid) from public;
revoke execute on function public.can_edit_course_directly(uuid) from anon;
grant execute on function public.can_edit_course_directly(uuid) to authenticated, service_role;

-- ── 3. A round by someone else fixes the course ──────────────────────────────
create or replace function public.games_fix_course_on_foreign_use()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
  begin
    if new.course_id is not null then
      update public.courses c
        set fixed_at = now()
        where c.id = new.course_id
          and c.fixed_at is null
          and c.created_by is distinct from new.created_by;
    end if;
    return new;
  end;
$$;

revoke all on function public.games_fix_course_on_foreign_use() from public;
revoke execute on function public.games_fix_course_on_foreign_use() from anon, authenticated;

drop trigger if exists games_fix_course_on_foreign_use on public.games;
create trigger games_fix_course_on_foreign_use
  after insert or update of course_id on public.games
  for each row execute function public.games_fix_course_on_foreign_use();

-- ── 4. Only an admin sets fixed_at / fixed_by or moves created_by ────────────
create or replace function public.guard_courses_fixed_columns()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
  begin
    -- Our own SECURITY DEFINER code runs as the owner, the service role has no
    -- JWT, and admins set the columns through fix_course.
    if current_user not in ('authenticated', 'anon')
       or auth.uid() is null
       or public.is_admin() then
      return new;
    end if;

    if tg_op = 'INSERT' then
      if new.fixed_at is not null or new.fixed_by is not null then
        raise exception 'courses.fixed_at and fixed_by are set by an administrator'
          using errcode = 'insufficient_privilege';
      end if;
      return new;
    end if;

    if new.fixed_at is distinct from old.fixed_at
       or new.fixed_by is distinct from old.fixed_by
       or new.created_by is distinct from old.created_by then
      raise exception 'courses.fixed_at, fixed_by and created_by are set by an administrator'
        using errcode = 'insufficient_privilege';
    end if;
    return new;
  end;
$$;

revoke all on function public.guard_courses_fixed_columns() from public;
grant execute on function public.guard_courses_fixed_columns() to authenticated, service_role;

drop trigger if exists guard_courses_fixed_columns on public.courses;
create trigger guard_courses_fixed_columns
  before insert or update on public.courses
  for each row execute function public.guard_courses_fixed_columns();

-- ── 5. Creator policies ──────────────────────────────────────────────────────
create policy "courses creator update while unfixed"
  on public.courses for update to authenticated
  using (public.can_edit_course_directly(id))
  with check (public.can_edit_course_directly(id));

create policy "courses creator delete while unfixed"
  on public.courses for delete to authenticated
  using (public.can_edit_course_directly(id));

create policy "holes creator update while unfixed"
  on public.course_holes for update to authenticated
  using (public.can_edit_course_directly(course_id))
  with check (public.can_edit_course_directly(course_id));

create policy "holes creator delete while unfixed"
  on public.course_holes for delete to authenticated
  using (public.can_edit_course_directly(course_id));

create policy "tees creator update while unfixed"
  on public.tee_boxes for update to authenticated
  using (public.can_edit_course_directly(course_id))
  with check (public.can_edit_course_directly(course_id));

create policy "tees creator delete while unfixed"
  on public.tee_boxes for delete to authenticated
  using (public.can_edit_course_directly(course_id));

alter policy "holes authenticated insert own" on public.course_holes
  with check (public.can_edit_course_directly(course_id));

alter policy "tees authenticated insert own" on public.tee_boxes
  with check (public.can_edit_course_directly(course_id));

-- ── 6. Proposals ─────────────────────────────────────────────────────────────
create table public.course_change_proposals (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  proposed_by uuid null references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  payload jsonb not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  decided_at timestamptz null,
  decided_by uuid null references public.users(id) on delete set null,
  constraint course_change_proposals_payload_shape check (
    jsonb_typeof(payload) = 'object'
    and jsonb_typeof(payload -> 'name') = 'string'
    and jsonb_typeof(payload -> 'nineHoles') = 'boolean'
    and jsonb_typeof(payload -> 'holes') = 'array'
    and jsonb_array_length(payload -> 'holes') = 18
    and jsonb_typeof(payload -> 'teeBoxes') = 'array'
  ),
  constraint course_change_proposals_decided check (
    (status = 'pending') = (decided_at is null)
  )
);

comment on table public.course_change_proposals is
  'Forslag til endring av en bane den som foreslår ikke kan rette selv (#3104). payload er hele banen slik den blir.';

create unique index course_change_proposals_one_pending
  on public.course_change_proposals (course_id, proposed_by)
  where status = 'pending';

create index course_change_proposals_course_status
  on public.course_change_proposals (course_id, status);

alter table public.course_change_proposals enable row level security;

create policy "course proposals insert own"
  on public.course_change_proposals for insert to authenticated
  with check (
    proposed_by = (select auth.uid())
    and not public.can_edit_course_directly(course_id)
  );

create policy "course proposals select own or admin"
  on public.course_change_proposals for select to authenticated
  using (proposed_by = (select auth.uid()) or public.is_admin());

-- The proposer replaces a pending proposal by deleting it first (B5).
create policy "course proposals delete own pending"
  on public.course_change_proposals for delete to authenticated
  using (proposed_by = (select auth.uid()) and status = 'pending');

revoke all on public.course_change_proposals from anon;

create or replace function public.stamp_course_change_proposal()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
  begin
    if auth.uid() is not null then
      new.proposed_by := auth.uid();
    end if;
    new.status := 'pending';
    new.created_at := now();
    new.decided_at := null;
    new.decided_by := null;
    return new;
  end;
$$;

revoke all on function public.stamp_course_change_proposal() from public;
grant execute on function public.stamp_course_change_proposal() to authenticated, service_role;

create trigger stamp_course_change_proposal
  before insert on public.course_change_proposals
  for each row execute function public.stamp_course_change_proposal();

-- ── 7. The admin's three taps ────────────────────────────────────────────────
create or replace function public.fix_course(p_course_id uuid)
  returns timestamptz
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_fixed_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;

  update public.courses
    set fixed_at = now(), fixed_by = auth.uid()
    where id = p_course_id and fixed_at is null
    returning fixed_at into v_fixed_at;

  if v_fixed_at is null then
    select c.fixed_at into v_fixed_at from public.courses c where c.id = p_course_id;
    if not found then
      raise exception 'course_not_found';
    end if;
  end if;
  return v_fixed_at;
end;
$$;

revoke all on function public.fix_course(uuid) from public;
revoke execute on function public.fix_course(uuid) from anon;
grant execute on function public.fix_course(uuid) to authenticated;

create or replace function public.approve_course_proposal(
  p_proposal_id uuid,
  p_tee_hard_delete jsonb,
  p_tee_archive jsonb
)
  returns uuid
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_proposal public.course_change_proposals%rowtype;
  v_tees jsonb;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;

  select * into v_proposal
    from public.course_change_proposals
    where id = p_proposal_id
    for update;
  if not found then
    raise exception 'proposal_not_found';
  end if;
  if v_proposal.status <> 'pending' then
    raise exception 'proposal_not_pending';
  end if;
  if not exists (select 1 from public.courses c where c.id = v_proposal.course_id) then
    raise exception 'course_not_found';
  end if;

  v_tees := coalesce(v_proposal.payload -> 'teeBoxes', '[]'::jsonb);

  perform public.update_course_with_layout(
    v_proposal.course_id,
    v_proposal.payload ->> 'name',
    coalesce(v_proposal.proposed_by, auth.uid()),
    v_proposal.payload -> 'holes',
    coalesce(
      (select jsonb_agg(t.tee) from jsonb_array_elements(v_tees) as t(tee)
        where nullif(t.tee ->> 'id', '') is not null),
      '[]'::jsonb
    ),
    coalesce(
      (select jsonb_agg(t.tee) from jsonb_array_elements(v_tees) as t(tee)
        where nullif(t.tee ->> 'id', '') is null),
      '[]'::jsonb
    ),
    coalesce(p_tee_hard_delete, '[]'::jsonb),
    coalesce(p_tee_archive, '[]'::jsonb),
    coalesce((v_proposal.payload ->> 'nineHoles')::boolean, false)
  );

  update public.course_change_proposals
    set status = 'approved', decided_at = now(), decided_by = auth.uid()
    where id = p_proposal_id;

  return v_proposal.course_id;
end;
$$;

revoke all on function public.approve_course_proposal(uuid, jsonb, jsonb) from public;
revoke execute on function public.approve_course_proposal(uuid, jsonb, jsonb) from anon;
grant execute on function public.approve_course_proposal(uuid, jsonb, jsonb) to authenticated;

create or replace function public.reject_course_proposal(p_proposal_id uuid)
  returns uuid
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_course_id uuid;
  v_status text;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;

  select course_id, status into v_course_id, v_status
    from public.course_change_proposals
    where id = p_proposal_id
    for update;
  if not found then
    raise exception 'proposal_not_found';
  end if;
  if v_status <> 'pending' then
    raise exception 'proposal_not_pending';
  end if;

  update public.course_change_proposals
    set status = 'rejected', decided_at = now(), decided_by = auth.uid()
    where id = p_proposal_id;

  return v_course_id;
end;
$$;

revoke all on function public.reject_course_proposal(uuid) from public;
revoke execute on function public.reject_course_proposal(uuid) from anon;
grant execute on function public.reject_course_proposal(uuid) to authenticated;

-- ── 8. Two new kinds ─────────────────────────────────────────────────────────
-- Same drop and re-add as 0260, whose list this one keeps.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'invite',
    'peer_approval_request',
    'scorecard_submitted',
    'scorecard_approved',
    'scorecard_rejected',
    'scorecard_reopened',
    'game_finished',
    'game_reopened',
    'product_update',
    'team_invite',
    'registration_request',
    'registration_approved',
    'registration_rejected',
    'registration_expired',
    'team_member_withdrew',
    'deliver_reminder',
    'cup_finished',
    'cup_started',
    'club_join_request',
    'club_role_changed',
    'friend_request',
    'friend_accepted',
    'player_added',
    'game_started',
    'auto_start_blocked',
    'achievement_unlocked',
    'idea_built',
    'payment_reminder',
    'cup_signup',
    'cup_lineup_revealed',
    'missing_score_reminder',
    'all_scorecards_delivered',
    'game_stale_reminder',
    'league_round_open',
    'league_round_closing',
    'league_marker_request',
    'game_moved',
    'game_cancelled',
    'friend_achievement',
    'organizer_evening_status',
    'tee_time_changed',
    'kavalkade_open',
    'course_change_proposed',
    'course_change_decided'
  ));
