-- 0268_proposed_tees.sql
-- =============================================================================
-- #3104 (owner, 19.12): a tee a player proposes in the wizard can be used at
-- once in the round being made. The admin's approval only lets everyone else
-- use it. Before this, «Legg til tee» on a fixed course stored the tee only
-- inside the proposal's payload, and no tee row existed until an admin
-- approved (approve_course_proposal inserted a copy).
--
--   1. tee_boxes.proposed_at / proposed_by. proposed_at set = a proposed tee:
--      a real row the proposer's rounds can point at, not yet for everyone.
--      Null = an ordinary tee (every tee before this migration). proposed_by is
--      the player who proposed it; the visibility rule keys on proposed_at, so
--      a proposer whose row goes away (on delete set null) never makes the tee
--      public by accident.
--   2. Who sees a proposed tee (one home: the select policy on tee_boxes, so
--      every list of tees on the web and in the app follows it unchanged):
--      the proposer, an admin, and the organiser and players of a round that
--      uses the tee (games.tee_box_id, or one player's own tee,
--      game_players.tee_box_id from 0266). Those are exactly the people who
--      can read such a round (games select, 0263), so a round is never shown
--      without its tee. Anon sees ordinary tees only.
--   3. guard_tee_boxes_proposed_columns: a signed-in non-admin never sets or
--      changes proposed_at or proposed_by. A player cannot make their own tee
--      public, and cannot insert a proposed tee in someone else's name. Same
--      pattern as guard_courses_fixed_columns (0265).
--   4. propose_course_change(course, payload): the one way a proposal is
--      stored from now on. In one transaction it replaces the caller's pending
--      proposal on the course, inserts every new tee of the payload as a
--      proposed tee of the caller (the payload gets the new ids), drops tees
--      proposed by someone else from the payload, keeps the caller's tees from
--      the proposal it replaces (a second «Legg til tee» does not take the
--      first tee from its round), and stores the proposal. All of it, or none.
--   5. approve_course_proposal: the proposer's proposed tees in the payload
--      become ordinary tees (the same rows, no copy). A tee proposed by someone
--      else is left out of the rewrite. reject_course_proposal is unchanged: a
--      rejected tee stays proposed, the rounds that use it keep it, and nobody
--      else gets it.
--
-- DIRECTION: old code with this applied works unchanged. The columns are
-- nullable with no backfill, so every existing tee stays visible to all; the
-- old route still inserts proposals itself (the 0265 insert policy stays) and
-- the old approval path for a tee without an id (insert from the payload)
-- still runs. Apply BEFORE the code: the new route calls
-- propose_course_change and the new readers filter on proposed_at.
-- =============================================================================

-- ── 1. The columns ───────────────────────────────────────────────────────────
alter table public.tee_boxes
  add column proposed_at timestamptz null,
  add column proposed_by uuid null references public.users(id) on delete set null;

comment on column public.tee_boxes.proposed_at is
  'Foreslått tee fra dette tidspunktet (#3104, 19.12): bare forslagsstilleren, admin og spillerne i rundene som bruker den, ser den. Null = vanlig tee for alle.';
comment on column public.tee_boxes.proposed_by is
  'Spilleren som foreslo teen (#3104, 19.12). Settes bare av propose_course_change.';

-- ── 2. Who sees a proposed tee ───────────────────────────────────────────────
create or replace function public.can_see_proposed_tee(p_tee_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select public.is_admin()
    or exists (
      select 1 from public.tee_boxes t
      where t.id = p_tee_id and t.proposed_by = auth.uid()
    )
    or exists (
      select 1 from public.games g
      where g.tee_box_id = p_tee_id
        and (g.created_by = auth.uid() or public.is_in_game(g.id))
    )
    or exists (
      select 1 from public.game_players gp
      join public.games g on g.id = gp.game_id
      where gp.tee_box_id = p_tee_id
        and (g.created_by = auth.uid() or public.is_in_game(g.id))
    );
$$;

revoke all on function public.can_see_proposed_tee(uuid) from public;
-- anon too: the policy below reaches it for a proposed tee, and a missing
-- grant would fail the whole read instead of hiding the row.
grant execute on function public.can_see_proposed_tee(uuid) to anon, authenticated, service_role;

drop policy "tees select all" on public.tee_boxes;
-- Ordinary tees first: the function only runs for the few proposed rows.
create policy "tees select ordinary or proposed visible"
  on public.tee_boxes for select
  using (
    proposed_at is null
    or public.can_see_proposed_tee(id)
  );

-- ── 3. Only our own code sets proposed_at / proposed_by ──────────────────────
create or replace function public.guard_tee_boxes_proposed_columns()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
  begin
    -- Our own SECURITY DEFINER code (propose_course_change, the approval) runs
    -- as the owner, the service role has no JWT, and an admin may tidy a tee.
    if current_user not in ('authenticated', 'anon')
       or auth.uid() is null
       or public.is_admin() then
      return new;
    end if;

    if tg_op = 'INSERT' then
      if new.proposed_at is not null or new.proposed_by is not null then
        raise exception 'tee_boxes.proposed_at and proposed_by are set by a course proposal'
          using errcode = 'insufficient_privilege';
      end if;
      return new;
    end if;

    if new.proposed_at is distinct from old.proposed_at
       or new.proposed_by is distinct from old.proposed_by then
      raise exception 'tee_boxes.proposed_at and proposed_by are set by a course proposal'
        using errcode = 'insufficient_privilege';
    end if;
    return new;
  end;
$$;

revoke all on function public.guard_tee_boxes_proposed_columns() from public;
grant execute on function public.guard_tee_boxes_proposed_columns() to authenticated, service_role;

drop trigger if exists guard_tee_boxes_proposed_columns on public.tee_boxes;
create trigger guard_tee_boxes_proposed_columns
  before insert or update on public.tee_boxes
  for each row execute function public.guard_tee_boxes_proposed_columns();

-- ── 4. Storing a proposal ────────────────────────────────────────────────────
-- p_payload is the whole course as it should become (ParsedCourseForm, 0265),
-- parsed by the route. Answers {proposal_id, tee_ids (the new tees, in payload
-- order), replaced_ids (the pending proposals it replaced), payload (as
-- stored)}. Raises unauthorized, course_not_found, direct_edit (the caller
-- edits the course directly and has nothing to propose), invalid_payload and
-- too_many_tees (MAX_TEE_BOXES in lib/courses/constants.ts, 7).
create or replace function public.propose_course_change(p_course_id uuid, p_payload jsonb)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_replaced_ids uuid[];
  v_old_tee_ids text[];
  v_tees jsonb := '[]'::jsonb;
  v_new_ids uuid[] := '{}';
  v_tee jsonb;
  v_tee_id uuid;
  v_payload jsonb;
  v_proposal_id uuid;
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.courses c where c.id = p_course_id) then
    raise exception 'course_not_found';
  end if;
  if public.can_edit_course_directly(p_course_id) then
    raise exception 'direct_edit';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object'
     or jsonb_typeof(p_payload -> 'teeBoxes') is distinct from 'array' then
    raise exception 'invalid_payload';
  end if;

  -- One pending proposal per player and course (0265): the new one replaces it.
  with deleted as (
    delete from public.course_change_proposals
      where course_id = p_course_id and proposed_by = v_uid and status = 'pending'
      returning id, payload
  )
  select
    coalesce(array_agg(distinct d.id), '{}'),
    coalesce(array_agg(distinct t.tee ->> 'id') filter (where nullif(t.tee ->> 'id', '') is not null), '{}')
  into v_replaced_ids, v_old_tee_ids
  from deleted d
  left join lateral jsonb_array_elements(
    case when jsonb_typeof(d.payload -> 'teeBoxes') = 'array' then d.payload -> 'teeBoxes' else '[]'::jsonb end
  ) as t(tee) on true;

  for v_tee in select e.value from jsonb_array_elements(p_payload -> 'teeBoxes') as e(value) loop
    if nullif(v_tee ->> 'id', '') is null then
      insert into public.tee_boxes (
        course_id, name, color, length_meters,
        slope_mens, course_rating_mens, par_total_mens,
        slope_ladies, course_rating_ladies, par_total_ladies,
        slope_juniors, course_rating_juniors, par_total_juniors,
        proposed_at, proposed_by
      ) values (
        p_course_id, v_tee ->> 'name', v_tee ->> 'color', (v_tee ->> 'length_meters')::int,
        (v_tee ->> 'slope_mens')::int, (v_tee ->> 'course_rating_mens')::numeric, (v_tee ->> 'par_total_mens')::int,
        (v_tee ->> 'slope_ladies')::int, (v_tee ->> 'course_rating_ladies')::numeric, (v_tee ->> 'par_total_ladies')::int,
        (v_tee ->> 'slope_juniors')::int, (v_tee ->> 'course_rating_juniors')::numeric, (v_tee ->> 'par_total_juniors')::int,
        now(), v_uid
      )
      returning id into v_tee_id;
      v_new_ids := v_new_ids || v_tee_id;
      v_tees := v_tees || jsonb_build_array(jsonb_set(v_tee, '{id}', to_jsonb(v_tee_id::text)));
    elsif exists (
      -- An ordinary tee on the course, or one this player proposed. A tee
      -- someone else proposed is not theirs to propose, and an id from another
      -- course means nothing here.
      select 1 from public.tee_boxes t
      where t.id::text = v_tee ->> 'id'
        and t.course_id = p_course_id
        and (t.proposed_at is null or t.proposed_by = v_uid)
    ) then
      v_tees := v_tees || jsonb_build_array(v_tee);
    end if;
  end loop;

  -- A second proposal keeps the player's tees from the one it replaces.
  v_tees := v_tees || coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', t.id::text, 'name', t.name, 'color', t.color, 'length_meters', t.length_meters,
        'slope_mens', t.slope_mens, 'course_rating_mens', t.course_rating_mens, 'par_total_mens', t.par_total_mens,
        'slope_ladies', t.slope_ladies, 'course_rating_ladies', t.course_rating_ladies, 'par_total_ladies', t.par_total_ladies,
        'slope_juniors', t.slope_juniors, 'course_rating_juniors', t.course_rating_juniors, 'par_total_juniors', t.par_total_juniors
      ) order by t.name)
    from public.tee_boxes t
    where t.course_id = p_course_id
      and t.proposed_at is not null
      and t.proposed_by = v_uid
      and t.archived_at is null
      and t.id::text = any(v_old_tee_ids)
      and not exists (
        select 1 from jsonb_array_elements(v_tees) as k(tee) where k.tee ->> 'id' = t.id::text
      )
  ), '[]'::jsonb);

  if jsonb_array_length(v_tees) > 7 then
    raise exception 'too_many_tees';
  end if;

  v_payload := jsonb_set(p_payload, '{teeBoxes}', v_tees);
  insert into public.course_change_proposals (course_id, proposed_by, payload)
    values (p_course_id, v_uid, v_payload)
    returning id into v_proposal_id;

  return jsonb_build_object(
    'proposal_id', v_proposal_id,
    'tee_ids', to_jsonb(v_new_ids),
    'replaced_ids', to_jsonb(v_replaced_ids),
    'payload', v_payload
  );
end;
$$;

revoke all on function public.propose_course_change(uuid, jsonb) from public;
revoke execute on function public.propose_course_change(uuid, jsonb) from anon;
grant execute on function public.propose_course_change(uuid, jsonb) to authenticated;

-- ── 5. Approval publishes the proposer's tees ────────────────────────────────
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

  -- #3104 19.12: a tee someone else proposed is theirs to have decided; this
  -- proposal neither changes nor publishes it.
  v_tees := coalesce((
    select jsonb_agg(t.tee)
    from jsonb_array_elements(coalesce(v_proposal.payload -> 'teeBoxes', '[]'::jsonb)) as t(tee)
    where nullif(t.tee ->> 'id', '') is null
       or not exists (
         select 1 from public.tee_boxes b
         where b.id::text = t.tee ->> 'id'
           and b.proposed_at is not null
           and b.proposed_by is distinct from v_proposal.proposed_by
       )
  ), '[]'::jsonb);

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
    -- A tee without an id comes from a proposal stored before this migration.
    coalesce(
      (select jsonb_agg(t.tee) from jsonb_array_elements(v_tees) as t(tee)
        where nullif(t.tee ->> 'id', '') is null),
      '[]'::jsonb
    ),
    coalesce(p_tee_hard_delete, '[]'::jsonb),
    coalesce(p_tee_archive, '[]'::jsonb),
    coalesce((v_proposal.payload ->> 'nineHoles')::boolean, false)
  );

  -- The proposed tees become ordinary: the same rows the rounds point at.
  update public.tee_boxes b
    set proposed_at = null
    where b.course_id = v_proposal.course_id
      and b.proposed_at is not null
      and b.proposed_by is not distinct from v_proposal.proposed_by
      and b.id::text in (select t.tee ->> 'id' from jsonb_array_elements(v_tees) as t(tee));

  update public.course_change_proposals
    set status = 'approved', decided_at = now(), decided_by = auth.uid()
    where id = p_proposal_id;

  return v_proposal.course_id;
end;
$$;

revoke all on function public.approve_course_proposal(uuid, jsonb, jsonb) from public;
revoke execute on function public.approve_course_proposal(uuid, jsonb, jsonb) from anon;
grant execute on function public.approve_course_proposal(uuid, jsonb, jsonb) to authenticated;
