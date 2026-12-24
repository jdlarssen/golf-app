-- 0276_cup_groups_guests_organiser_scoring.sql
-- =============================================================================
-- #3174 part 4b - guests in the cup, and the organiser keeps score for a group.
--
--   1. tournament_participants.group_number: the group the organiser put a
--      player in, before a round exists. A group is four players, two from each
--      team, so a player without a team has no group.
--   2. save_cup_groups: writes the groups of a whole round in one statement
--      set. Service role only.
--   3. Whoever manages a cup reads its round cards and keeps score on them, also
--      when they do not play: SELECT on games, game_players, users and scores,
--      INSERT and UPDATE on scores. One restrictive policy closes what reading a
--      card would otherwise have opened: strokes of their own on it.
--   4. guest_usable_by: a guest signed up for a cup can be put in a round by
--      whoever manages that cup. Without it a second club admin could not save
--      a round with a guest the first one added.
--   5. A stroke keeps its game, its player and its hole. The policies in 3 rest
--      on it: they decide by the row's own game and player.
--
-- WHERE THE RULE LIVES (trap #3, #4): can_manage_tournament (0155) says who
-- manages a cup. The two functions below only add what a round card is and
-- which card is open. The app writes strokes through upsert_score_if_newer as
-- the signed-in user, so these policies are the enforcement.
--
-- WHAT DOES NOT OPEN: the matches that read a round card, a game outside a cup,
-- a delivered card, a withdrawn player, a round that is not active. A stroke is
-- still written in the organiser's own name (entered_by).
--
-- WHO WRITES group_number: the server's routes with the service role, behind
-- requireCupManager. tournament_participants has no write policy (0155).
--
-- DIRECTION: additive. Apply BEFORE the code. Code from before this migration
-- keeps working against it.
-- =============================================================================

-- ── 1. The group ────────────────────────────────────────────────────────────
alter table public.tournament_participants
  add column group_number smallint null,
  add constraint tournament_participants_group_number_check
    check (group_number is null or group_number >= 1),
  add constraint tournament_participants_group_needs_team
    check (group_number is null or team_number is not null);

comment on column public.tournament_participants.group_number is
  '#3174 (0276): gruppa arrangøren har satt spilleren i. NULL = ikke satt. Bare tjenesterollen skriver den.';

-- ── 2. The groups of a round ────────────────────────────────────────────────
-- The players in the lists get their group. Everyone else in the cup gets none:
-- the numbers belong to this round, and an old number would take a seat in it.
create function public.save_cup_groups(
  p_tournament_id uuid,
  p_user_ids uuid[],
  p_group_numbers smallint[]
) returns integer
  language plpgsql
  security definer
  set search_path to ''
as $function$
  declare
    v_saved integer;
  begin
    if cardinality(p_user_ids) <> cardinality(p_group_numbers) then
      raise exception 'one group number per player'
        using errcode = 'invalid_parameter_value';
    end if;

    update public.tournament_participants tp
       set group_number = null
     where tp.tournament_id = p_tournament_id
       and tp.group_number is not null
       and tp.user_id <> all (p_user_ids);

    update public.tournament_participants tp
       set group_number = g.group_number
      from unnest(p_user_ids, p_group_numbers) as g(user_id, group_number)
     where tp.tournament_id = p_tournament_id
       and tp.user_id = g.user_id;
    get diagnostics v_saved = row_count;
    return v_saved;
  end;
  $function$;

comment on function public.save_cup_groups(uuid, uuid[], smallint[]) is
  '#3174 (0276): the groups of a cup round. Returns how many players got one. Service role only.';

revoke all on function public.save_cup_groups(uuid, uuid[], smallint[])
  from public, anon, authenticated;
grant execute on function public.save_cup_groups(uuid, uuid[], smallint[]) to service_role;

-- ── 3. The organiser and the round card ─────────────────────────────────────
create function public.manages_round_card(p_game_id uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select exists (
    select 1
      from public.games g
     where g.id = p_game_id
       and g.is_round_card
       and g.tournament_id is not null
       and public.can_manage_tournament(g.tournament_id)
  );
$function$;

comment on function public.manages_round_card(uuid) is
  '#3174 (0276): the game is a round card in a cup the caller manages.';

-- The same card, open for a stroke: the round is in progress, and the player is
-- on the card, has not delivered and has not withdrawn.
create function public.can_keep_round_card(p_game_id uuid, p_player uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select exists (
    select 1
      from public.games g
      join public.game_players gp on gp.game_id = g.id
     where g.id = p_game_id
       and g.is_round_card
       and g.status = 'active'
       and g.tournament_id is not null
       and gp.user_id = p_player
       and gp.submitted_at is null
       and gp.withdrawn_at is null
       and public.can_manage_tournament(g.tournament_id)
  );
$function$;

comment on function public.can_keep_round_card(uuid, uuid) is
  '#3174 (0276): the caller manages the cup and may write a stroke for this player now.';

create function public.is_player_on_managed_round_card(p_user_id uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select exists (
    select 1
      from public.game_players gp
      join public.games g on g.id = gp.game_id
     where gp.user_id = p_user_id
       and g.is_round_card
       and g.tournament_id is not null
       and public.can_manage_tournament(g.tournament_id)
  );
$function$;

comment on function public.is_player_on_managed_round_card(uuid) is
  '#3174 (0276): the user is on a round card in a cup the caller manages.';

revoke all on function public.manages_round_card(uuid) from public, anon;
revoke all on function public.can_keep_round_card(uuid, uuid) from public, anon;
revoke all on function public.is_player_on_managed_round_card(uuid) from public, anon;
grant execute on function public.manages_round_card(uuid) to authenticated, service_role;
grant execute on function public.can_keep_round_card(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_player_on_managed_round_card(uuid) to authenticated, service_role;

create policy "games select managed round card" on public.games
  for select to authenticated
  using (
    is_round_card
    and tournament_id is not null
    and public.can_manage_tournament(tournament_id)
  );

create policy "game_players select managed round card" on public.game_players
  for select to authenticated
  using (public.manages_round_card(game_id));

create policy "users select players on managed round cards" on public.users
  for select to authenticated
  using (public.is_player_on_managed_round_card(id));

create policy "scores select managed round card" on public.scores
  for select to authenticated
  using (public.manages_round_card(game_id));

create policy "scores insert managed round card" on public.scores
  for insert to authenticated
  with check (
    entered_by = (select auth.uid())
    and public.can_keep_round_card(game_id, user_id)
  );

create policy "scores update managed round card" on public.scores
  for update to authenticated
  using (public.can_keep_round_card(game_id, user_id))
  with check (
    entered_by = (select auth.uid())
    and public.can_keep_round_card(game_id, user_id)
  );

-- "scores insert by flight" (0092) lets a user write their own strokes in any
-- active game they can READ. That held while only its players could read one.
-- The organiser now reads the round card, so the list has to be asked: your own
-- strokes need a place on it. Restrictive, so it narrows every insert policy and
-- grants nothing. The admin branch in 0092 stays open.
create policy "scores insert own strokes only as a player" on public.scores
  as restrictive
  for insert to authenticated
  with check (
    user_id <> (select auth.uid())
    or public.is_in_game(game_id)
    or public.is_admin()
  );

-- ── 4. Guests in a cup with more than one organiser ─────────────────────────
-- 0251 plus the last branch. Who manages a cup is spelled out here and not asked
-- of can_manage_tournament, because the actor is an argument, not auth.uid().
create or replace function public.guest_usable_by(p_actor uuid, p_guest uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select exists (
      select 1 from public.users a
       where a.id = p_actor
         and a.is_admin
    )
    or exists (
      select 1 from public.users u
       where u.id = p_guest
         and u.is_guest
         and u.guest_created_by = p_actor
    )
    or exists (
      select 1
        from public.game_players gp
        join public.games g on g.id = gp.game_id
       where gp.user_id = p_guest
         and g.created_by = p_actor
    )
    or exists (
      select 1
        from public.tournament_participants tp
        join public.tournaments t on t.id = tp.tournament_id
       where tp.user_id = p_guest
         and (
           (t.group_id is null and t.created_by = p_actor)
           or exists (
             select 1 from public.group_members gm
              where gm.group_id = t.group_id
                and gm.user_id = p_actor
                and gm.role in ('owner', 'admin')
           )
         )
    );
$function$;

-- ── 5. A stroke keeps its game, its player and its hole ─────────────────────
-- 0109 plus the first check. A policy sees either the old row or the new one,
-- and permissive WITH CHECKs are OR-ed, so the rule lives in the guard that
-- already says what a signed-in client may change on a stroke. The service role
-- and admins pass, as before. upsert_score_if_newer never sets the three columns.
create or replace function public.guard_scores_self_update()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $function$
  declare
    -- Clock skew and offline writes that waited in the queue.
    v_clock_skew_tolerance interval := interval '5 minutes';
  begin
    if auth.uid() is null or public.is_admin() then
      return new;
    end if;

    if (new.game_id, new.user_id, new.hole_number)
       is distinct from (old.game_id, old.user_id, old.hole_number) then
      raise exception
        'a stroke keeps its game, player and hole (scores.game_id, user_id, hole_number)'
        using errcode = 'insufficient_privilege';
    end if;

    if new.client_updated_at < old.client_updated_at then
      raise exception
        'client_updated_at may not move backward (scores LWW key is monotonic-only, scores.client_updated_at)'
        using errcode = 'insufficient_privilege';
    end if;

    if new.client_updated_at > now() + v_clock_skew_tolerance then
      raise exception
        'client_updated_at too far in the future — possible LWW poisoning attempt (scores.client_updated_at)'
        using errcode = 'insufficient_privilege';
    end if;

    return new;
  end;
$function$;
