-- 0279_team_card_locked_when_one_delivers.sql
-- A team's strokes are locked once one of the team has delivered (#3174).
--
-- On a hole where the team shares a ball, one row holds the team's strokes. The
-- screens lock it when any active player on the team has delivered
-- (`teamDeliveredAt` in lib/games/teamDelivered.ts). This puts the same rule in the
-- database, for a signed-in client and for the scoring link. A signed-in stroke
-- does not wait for a delivery that is being written in the same moment, as on a
-- player's own card; the link does.
--
-- Which holes are shared has two homes: `modeCollapsesToTeamCard` in
-- lib/scoring/modes/types.ts and team_shares_ball_on_hole here.
-- lib/scoring/modes/teamBallDbRule.test.ts holds them alike.
--
-- Own-ball holes are as before: a player's own card locks them. So are finished
-- rounds (0148 decides there) and global admins.
--
-- Safe before or after the code deploy, and for the app builds already in the
-- stores: the answer in section 4 is one their queues settle. One exception: the
-- iPhone build 1.1.0 (3) rejects a card with the user's own login, one card at a
-- time. On a team that shares a ball, section 6 always refuses another player in
-- the flight, and refuses the one who created the round only while another active
-- teammate is still delivered. A global admin passes. The app shows the English text
-- from here. The Android build 1.1.0 (3), builds from 1.2.0 (4) and the web reject
-- through the server, and work. The iPhone build 1.1.0 (3) has no reopening, only the
-- rejection.

-- `create policy` takes ACCESS EXCLUSIVE on scores, held until `create trigger` on
-- game_players is done. An open transaction that has written to game_players would
-- keep every read and write of scores waiting with us. With this, the apply is
-- aborted instead, and nothing is changed. Both hold only when the whole file runs as
-- one transaction: statement by statement, the limit has no effect, and what ran
-- before an error stays.
set local lock_timeout = '3s';

-- ── 1. Does the team share a ball on this hole? ─────────────────────────────
create function public.team_shares_ball_on_hole(p_mode text, p_mode_config jsonb, p_hole integer)
 returns boolean
 language sql
 immutable
 set search_path to ''
as $function$
  select case
    when p_mode in ('texas_scramble', 'ambrose', 'florida_scramble',
                    'foursomes_matchplay', 'greensome_matchplay',
                    'chapman_matchplay', 'gruesome_matchplay') then true
    when p_mode = 'patsome' then p_hole >= 7
    -- A round card: the stretches in team_ball. A stretch that cannot be read
    -- counts as own ball, as in readTeamBallStretch.
    when p_mode = 'solo_strokeplay' then exists (
      select 1
        from jsonb_array_elements(
          case when jsonb_typeof(p_mode_config -> 'team_ball') = 'array'
               then p_mode_config -> 'team_ball' else '[]'::jsonb end
        ) as s(stretch)
       where case
         when jsonb_typeof(s.stretch -> 'from') = 'number'
          and jsonb_typeof(s.stretch -> 'to') = 'number'
          and s.stretch ->> 'format' in ('greensome_matchplay', 'foursomes_matchplay')
         then p_hole between (s.stretch ->> 'from')::numeric and (s.stretch ->> 'to')::numeric
         else false
       end
    )
    else false
  end;
$function$;

comment on function public.team_shares_ball_on_hole(text, jsonb, integer) is
  '#3174 (0279): the team shares one ball on this hole. Mirrors modeCollapsesToTeamCard.';

-- ── 2. Has a teammate delivered? ────────────────────────────────────────────
create function public.team_has_delivered(p_game_id uuid, p_player uuid, p_hole integer)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select exists (
    select 1
      from public.games g
      join public.game_players me on me.game_id = g.id
      join public.game_players mate
        on mate.game_id = g.id
       and mate.team_number = me.team_number
       and mate.user_id <> me.user_id
     where g.id = p_game_id
       and g.status = 'active'
       and me.user_id = p_player
       and mate.submitted_at is not null
       and mate.withdrawn_at is null
       and public.team_shares_ball_on_hole(g.game_mode, g.mode_config, p_hole)
       -- Answered only to somebody who can read the round, which covers all who
       -- can write a stroke in it. The scoring link asks as the service role,
       -- which has no auth.uid().
       and ((select auth.uid()) is null
            or g.created_by = (select auth.uid())
            or public.is_admin()
            or public.is_in_game(g.id)
            or public.manages_round_card(g.id))
  );
$function$;

comment on function public.team_has_delivered(uuid, uuid, integer) is
  '#3174 (0279): the team shares a ball on this hole, and an active teammate has delivered. False to a caller who cannot read the round.';

revoke all on function public.team_shares_ball_on_hole(text, jsonb, integer) from public, anon, authenticated;
revoke all on function public.team_has_delivered(uuid, uuid, integer) from public, anon;
grant execute on function public.team_shares_ball_on_hole(text, jsonb, integer) to service_role;
grant execute on function public.team_has_delivered(uuid, uuid, integer) to authenticated, service_role;

-- ── 3. A signed-in client ───────────────────────────────────────────────────
-- Restrictive: both narrow every policy on scores and grant nothing. The update
-- rule is a WITH CHECK and not a USING, so Postgres asks in this order: may the
-- caller write this row, is the phone's clock right (guard_scores_self_update),
-- and only then has a teammate delivered. A USING would hide the row and skip
-- the clock. Section 4 reads the policies' names from the error.
create policy "scores insert not after the team delivered" on public.scores
  as restrictive
  for insert to authenticated
  with check (
    not public.team_has_delivered(game_id, user_id, hole_number)
    or public.is_admin()
  );

create policy "scores update not after the team delivered" on public.scores
  as restrictive
  for update to authenticated
  using (true)
  with check (
    not public.team_has_delivered(game_id, user_id, hole_number)
    or public.is_admin()
  );

-- ── 4. The app's own way of writing ─────────────────────────────────────────
-- 0245 plus the answer to a stroke the rule above refuses. The phone cannot read
-- that lock from the player's own card, which is still open. The all-NULL answer
-- would mean «try again» without end, and an unsent stroke holds back the
-- delivery. So this refusal is answered as a stroke that lost to a newer one:
-- `was_applied` false, what the server has (no strokes when it has no row), and a
-- stamp 1 ms after the phone's. Every client drops the stroke from its queue and
-- shows the server's number. The stamp has to be newer than the phone's: with the
-- row's own, older stamp the clients read a refusal and try again. Nothing is
-- written. Every other refusal gets 0245's answer.
create or replace function public.upsert_score_if_newer(
  p_game_id uuid,
  p_user_id uuid,
  p_hole_number int,
  p_strokes int,
  p_entered_by uuid,
  p_client_updated_at timestamptz,
  p_putts int default null
) returns table(
  game_id uuid,
  user_id uuid,
  hole_number int,
  strokes int,
  putts int,
  entered_by uuid,
  client_updated_at timestamptz,
  updated_at timestamptz,
  was_applied boolean
)
language plpgsql
security invoker  -- still gated by RLS on the underlying scores table
set search_path = ''
as $$
declare
  v_existing public.scores%rowtype;
  v_team_lock boolean := false;
begin
  select * into v_existing
    from public.scores
   where scores.game_id = p_game_id
     and scores.user_id = p_user_id
     and scores.hole_number = p_hole_number;

  if not found then
    begin
      insert into public.scores(
        game_id, user_id, hole_number, strokes, putts, entered_by, client_updated_at
      ) values (
        p_game_id, p_user_id, p_hole_number, p_strokes, p_putts, p_entered_by, p_client_updated_at
      )
      returning scores.game_id, scores.user_id, scores.hole_number, scores.strokes, scores.putts,
                scores.entered_by, scores.client_updated_at, scores.updated_at, true
      into game_id, user_id, hole_number, strokes, putts, entered_by,
           client_updated_at, updated_at, was_applied;
    exception when insufficient_privilege then
      if sqlerrm like '%"scores insert not after the team delivered"%' then
        v_team_lock := true;
      -- Answer like the UPDATE path only for a locked card. Read as the
      -- caller (security invoker): a row the caller may not see does not
      -- count as locked.
      elsif not (
        exists (
          select 1 from public.game_players gp
           where gp.game_id = p_game_id
             and gp.user_id = p_user_id
             and (gp.submitted_at is not null or gp.withdrawn_at is not null)
        )
        or exists (
          select 1 from public.games g
           where g.id = p_game_id
             and g.status <> 'active'
        )
      ) then
        raise;
      end if;
      game_id := null;
      user_id := null;
      hole_number := null;
      strokes := null;
      putts := null;
      entered_by := null;
      client_updated_at := null;
      updated_at := null;
      was_applied := null;
    end;
  elsif p_client_updated_at > v_existing.client_updated_at then
    begin
      update public.scores
         set strokes = p_strokes,
             putts = p_putts,
             entered_by = p_entered_by,
             client_updated_at = p_client_updated_at,
             updated_at = now()
       where scores.game_id = p_game_id
         and scores.user_id = p_user_id
         and scores.hole_number = p_hole_number
      returning scores.game_id, scores.user_id, scores.hole_number, scores.strokes, scores.putts,
                scores.entered_by, scores.client_updated_at, scores.updated_at, true
      into game_id, user_id, hole_number, strokes, putts, entered_by,
           client_updated_at, updated_at, was_applied;
    exception when insufficient_privilege then
      if sqlerrm not like '%"scores update not after the team delivered"%' then
        raise;
      end if;
      v_team_lock := true;
    end;
  else
    -- Existing row is newer or equal — return it untouched.
    game_id := v_existing.game_id;
    user_id := v_existing.user_id;
    hole_number := v_existing.hole_number;
    strokes := v_existing.strokes;
    putts := v_existing.putts;
    entered_by := v_existing.entered_by;
    client_updated_at := v_existing.client_updated_at;
    updated_at := v_existing.updated_at;
    was_applied := false;
  end if;

  if v_team_lock then
    game_id := p_game_id;
    user_id := p_user_id;
    hole_number := p_hole_number;
    strokes := v_existing.strokes;
    putts := v_existing.putts;
    entered_by := coalesce(v_existing.entered_by, p_entered_by);
    client_updated_at := p_client_updated_at + interval '1 millisecond';
    updated_at := coalesce(v_existing.updated_at, now());
    was_applied := false;
  end if;
  return next;
end;
$$;

-- ── 5. The scoring link ─────────────────────────────────────────────────────
-- 0275 plus the rule. The service role passes the policies, so it is asked here.
create or replace function public.save_scoring_link_strokes(
  p_link_key text,
  p_strokes jsonb
) returns table(player_id uuid, hole integer, outcome text)
language plpgsql
security invoker
set search_path = ''
as $function$
  declare
    -- The same tolerance as guard_scores_insert_timestamp (0251), which lets
    -- the service role through.
    v_clock_skew_tolerance constant interval := interval '5 minutes';
    v_link_id uuid;
    v_game_id uuid;
    v_status public.game_status;
    v_refusal text;
    v_stroke record;
    v_locked boolean;
  begin
    -- Which round, without a lock; a link never moves to another round.
    select l.game_id into v_game_id
      from public.scoring_links l
     where l.link_key = p_link_key;
    -- The round before the link, as create_scoring_link: the other way round
    -- the two wait for each other when a link is replaced during a save.
    select g.status into v_status
      from public.games g
     where g.id = v_game_id
       and g.is_round_card
       for share;
    -- Read after the wait above, so a link replaced meanwhile is seen as off.
    if found then
      select l.id into v_link_id
        from public.scoring_links l
       where l.link_key = p_link_key
         and l.revoked_at is null
         for share;
    end if;
    if v_link_id is null then
      v_refusal := 'link_off';
    elsif v_status = 'finished' then
      v_refusal := 'finished';
    elsif v_status is distinct from 'active' then
      v_refusal := 'not_started';
    end if;

    if v_refusal is null then
      -- Every team in the batch, once and in one order, so a delivery that is
      -- being written is waited for.
      perform 1
        from public.game_players gp
       where gp.game_id = v_game_id
         and exists (
           select 1
             from jsonb_to_recordset(p_strokes) as x(player_id uuid)
             join public.game_players me
               on me.game_id = v_game_id and me.user_id = x.player_id
            where gp.user_id = me.user_id or gp.team_number = me.team_number
         )
       order by gp.user_id
         for share of gp;
    end if;

    for v_stroke in
      select x.player_id, x.hole, x.strokes, x.client_updated_at
        from rows from (
          jsonb_to_recordset(p_strokes)
            as (player_id uuid, hole integer, strokes integer, client_updated_at timestamptz)
        ) with ordinality as x(player_id, hole, strokes, client_updated_at, position)
       order by x.position
    loop
      player_id := v_stroke.player_id;
      hole := v_stroke.hole;
      if v_refusal is not null then
        outcome := v_refusal;
      elsif v_stroke.hole is null or v_stroke.hole not between 1 and 18 then
        outcome := 'bad_hole';
      elsif v_stroke.strokes is null or v_stroke.strokes not between 1 and 20 then
        outcome := 'bad_strokes';
      else
        select gp.submitted_at is not null or gp.withdrawn_at is not null into v_locked
          from public.game_players gp
         where gp.game_id = v_game_id
           and gp.user_id = v_stroke.player_id;
        if not found then
          outcome := 'not_in_group';
        elsif v_locked or public.team_has_delivered(v_game_id, v_stroke.player_id, v_stroke.hole) then
          -- A stroke the server already has is no refusal: the phone sends it
          -- again when the answer to the first call was lost.
          outcome := case when exists (
            select 1 from public.scores s
             where s.game_id = v_game_id
               and s.user_id = v_stroke.player_id
               and s.hole_number = v_stroke.hole
               and (s.strokes = v_stroke.strokes or s.client_updated_at >= v_stroke.client_updated_at)
          ) then 'newer_exists' else 'locked' end;
        else
          insert into public.scores as s (
            game_id, user_id, hole_number, strokes, entered_by, client_updated_at, scoring_link_id
          ) values (
            v_game_id, v_stroke.player_id, v_stroke.hole, v_stroke.strokes, v_stroke.player_id,
            case
              when v_stroke.client_updated_at > now() + v_clock_skew_tolerance then now()
              else coalesce(v_stroke.client_updated_at, now())
            end,
            v_link_id
          )
          on conflict (game_id, user_id, hole_number) do update
            set strokes = excluded.strokes,
                entered_by = excluded.entered_by,
                client_updated_at = excluded.client_updated_at,
                updated_at = now(),
                scoring_link_id = excluded.scoring_link_id
            where s.client_updated_at < excluded.client_updated_at;
          outcome := case when found then 'saved' else 'newer_exists' end;
        end if;
      end if;
      return next;
    end loop;
  end;
  $function$;

-- ── 6. Who opens a delivered card again ─────────────────────────────────────
-- The lock is as firm as the delivery. On a team that shares a ball, a delivered
-- card is opened by the one who created the round, a global admin or the server (a
-- rejection). Only the creator is held to the whole active team in one statement.
-- For a global admin and the server the app code sees to that (sharedCardUserIds in
-- lib/games/scoreOwner.ts). An AFTER trigger sees every row the statement changed,
-- so opening the team in one UPDATE passes.
create function public.guard_shared_card_reopen()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
  begin
    if auth.uid() is null or public.is_admin() then
      return null;
    end if;
    if exists (
      select 1
        from public.games g
        join generate_series(1, 18) as h(hole)
          on public.team_shares_ball_on_hole(g.game_mode, g.mode_config, h.hole)
       where g.id = new.game_id
         and (g.created_by is distinct from auth.uid()
              or exists (
                select 1 from public.game_players mate
                 where mate.game_id = new.game_id
                   and mate.team_number = new.team_number
                   and mate.submitted_at is not null
                   and mate.withdrawn_at is null))
    ) then
      raise exception
        'A shared team card is opened by the organiser, for the whole team (game_players.submitted_at)'
        using errcode = 'insufficient_privilege';
    end if;
    return null;
  end;
$function$;

revoke all on function public.guard_shared_card_reopen() from public, anon, authenticated;

create trigger guard_shared_card_reopen
  after update of submitted_at on public.game_players
  for each row
  when (old.submitted_at is not null and new.submitted_at is null and new.team_number is not null)
  execute function public.guard_shared_card_reopen();
