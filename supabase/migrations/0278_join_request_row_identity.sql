-- 0278_join_request_row_identity.sql
-- =============================================================================
-- #3192 - a request to join keeps what it is for and whom it is for.
--
--   1. group_join_requests keeps id, group_id and user_id.
--   2. game_registration_requests keeps id, game_id, user_id and
--      brought_by_user_id. A player changes only the status of their own.
--
-- WHO: every signed-in user who is not a global admin: the person who asked,
-- the club's admins and owner, the game's organiser. The service role and
-- global admins pass, as in the other guards.
--
-- WHERE THE RULE LIVES (trap #3, #4): in one BEFORE UPDATE guard per table. A
-- policy sees either the old row or the new one and cannot compare them, the
-- same reason as for scores (0276), game_players (0191) and invitations (0107).
-- Who may decide or withdraw a request stays the UPDATE policies' rule.
--
-- WHAT DOES NOT CHANGE: withdrawing one's own pending request, the stamps from
-- 0255, decide_join_request, the organiser's decision with its reason and team
-- columns, and the guests who follow their host out (0230).
--
-- DIRECTION: no code depends on this. Apply before or after the merge.
-- =============================================================================

-- ── 1. group_join_requests ──────────────────────────────────────────────────
-- 0255's function with one check added. It comes before the club admins'
-- way out, so it holds for them too.
create or replace function public.guard_group_join_requests_self_update()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $function$
  declare v_uid uuid := auth.uid();
  begin
    if v_uid is null or public.is_admin() then return new; end if;
    if (new.id, new.group_id, new.user_id)
       is distinct from (old.id, old.group_id, old.user_id) then
      raise exception
        'a request keeps its club and the person who asked (group_join_requests.id, group_id, user_id)'
        using errcode = 'insufficient_privilege';
    end if;
    if public.is_group_admin(old.group_id) then return new; end if;
    if new.decided_by_user_id is distinct from old.decided_by_user_id
       or new.decided_at is distinct from old.decided_at
       or new.message is distinct from old.message then
      raise exception 'Only your request status may change on self-withdraw (public.group_join_requests)'
        using errcode = 'insufficient_privilege';
    end if;
    -- 0255: the requester's timestamps are the server's.
    new.created_at := old.created_at;
    if old.status = 'pending' and new.status = 'withdrawn' then
      new.decided_at := now();
      new.decided_by_user_id := v_uid;
    end if;
    return new;
  end;
$function$;

comment on function public.guard_group_join_requests_self_update() is
  '#3192 (0278): a request keeps id, group_id and user_id for every signed-in non-admin. The requester changes only the status (0107), and the server stamps the withdrawal (0255).';

-- ── 2. game_registration_requests ───────────────────────────────────────────
create function public.guard_game_registration_requests_self_update()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $function$
  declare v_uid uuid := auth.uid();
  begin
    if v_uid is null or public.is_admin() then
      return new;
    end if;

    if (new.id, new.game_id, new.user_id, new.brought_by_user_id)
       is distinct from (old.id, old.game_id, old.user_id, old.brought_by_user_id) then
      raise exception
        'a request keeps its game, the person it is for and who brought them (game_registration_requests.id, game_id, user_id, brought_by_user_id)'
        using errcode = 'insufficient_privilege';
    end if;

    -- The organiser decides, their own request included.
    if exists (
      select 1 from public.games g
       where g.id = old.game_id
         and g.created_by = v_uid
    ) then
      return new;
    end if;

    -- The player's own request: the status and nothing else, so a new column is
    -- covered from its first day. Which status it may be is the policy's rule.
    if old.user_id = v_uid
       and (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status') then
      raise exception
        'only the status may change on your own request (public.game_registration_requests)'
        using errcode = 'insufficient_privilege';
    end if;

    -- Anyone else is a player whose guest follows them out: the policy lets no
    -- other row through, and withdraw_guests_of_removed_hosts (0230) writes the
    -- guest's row in the player's name.
    return new;
  end;
$function$;

comment on function public.guard_game_registration_requests_self_update() is
  '#3192 (0278): a request keeps id, game_id, user_id and brought_by_user_id for every signed-in non-admin. The organiser decides it, and the player changes only the status of their own.';

create trigger guard_game_registration_requests_self_update
  before update on public.game_registration_requests
  for each row execute function public.guard_game_registration_requests_self_update();

-- Trigger functions are not callable as RPCs (0137).
revoke execute on function public.guard_group_join_requests_self_update() from public, anon, authenticated;
revoke execute on function public.guard_game_registration_requests_self_update() from public, anon, authenticated;
