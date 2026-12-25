-- 0280_join_request_decision_rules.sql
-- =============================================================================
-- #3192 - three rules for requests to join a club or a game.
--
--   1. A withdrawn or rejected request is closed: it does not change. A request
--      waits for an answer once, from when it is sent. When the person may ask
--      again, the server opens the request: in a club after a withdrawal or a
--      rejection, in a game after the player withdrew a request of their own
--      that was not part of a team. A rejection in a game stands.
--      (group_join_requests and game_registration_requests)
--   2. A player who sends a request to join a game sets the game, themself and
--      the message. Times, the decision, the team and the host are the server's.
--      (game_registration_requests)
--   3. A team link points at a request in the same game.
--      (game_registration_requests.team_request_id)
--
-- WHO: every signed-in user who is not a global admin. The service role and
-- global admins pass, as in the other guards.
--
-- WHERE THE RULES LIVE (trap #3, #4): 1 and 3 in the BEFORE UPDATE guards from
-- 0278, one per table. 2 in a BEFORE INSERT guard, the way 0255 does it for
-- group_join_requests: values that are the server's are written over. A host
-- (brought_by_user_id) never gets that far for a player who is not a guest:
-- guard_brought_guest (0230) runs first and refuses the row. `id` stays as sent;
-- the primary key keeps it unique.
--
-- WHAT DOES NOT CHANGE: 0278's rule, withdrawing one's own waiting request,
-- what decide_join_request answers, the organiser's decision, closing an approved request,
-- the guests who follow their host out (0230), and everything the server writes:
-- a request opened again when the person asks again, the team sign-up, the
-- captaincy hand-over (0228) and the waiting list (0239).
--
-- TWO ANSWERS AT ONCE: decide_join_request (0105) now locks the request while it
-- decides, so the second club admin waits and reads `already_decided`. The guards
-- lead with the same word when the request is closed.
--
-- DIRECTION: 0278 comes first. No code depends on this. Apply before or after
-- the merge. It changes no rows.
-- =============================================================================

-- ── group_join_requests: 0278's function with rule 1 added ──────────────────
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
    -- 0280: closed is closed, and only the server makes a request wait again.
    if (old.status in ('withdrawn', 'rejected') and new is distinct from old)
       or (new.status = 'pending' and old.status <> 'pending') then
      raise exception
        'already_decided: a closed request is not opened or decided again (public.group_join_requests)'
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
  '#3192 (0278, 0280): for every signed-in non-admin a request keeps id, group_id and user_id, a withdrawn or rejected request does not change, and no request goes back to pending. The requester changes only the status (0107), and the server stamps the withdrawal (0255).';

-- ── game_registration_requests: 0278's function with rules 1 and 3 added ────
create or replace function public.guard_game_registration_requests_self_update()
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

    -- 0280: closed is closed, and only the server makes a request wait again.
    if (old.status in ('withdrawn', 'rejected') and new is distinct from old)
       or (new.status = 'pending' and old.status <> 'pending') then
      raise exception
        'already_decided: a closed request is not opened or decided again (public.game_registration_requests)'
        using errcode = 'insufficient_privilege';
    end if;

    -- 0280: a team is one game's.
    if new.team_request_id is distinct from old.team_request_id
       and new.team_request_id is not null
       and not exists (
         select 1 from public.game_registration_requests c
          where c.id = new.team_request_id
            and c.game_id = new.game_id
       ) then
      raise exception
        'a team link points at a request in the same game (game_registration_requests.team_request_id)'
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
  '#3192 (0278, 0280): for every signed-in non-admin a request keeps id, game_id, user_id and brought_by_user_id, a withdrawn or rejected request does not change, no request goes back to pending, and team_request_id points at a request in the same game. The organiser decides it, and the player changes only the status of their own.';

-- ── game_registration_requests: what the player sets when asking ────────────
-- Everyone who signs in writes only their own request here (the insert policy),
-- so the organiser's own request follows the same rule. A new column belongs in
-- this list unless it is the player's to set: the test counts the columns.
create function public.guard_game_registration_requests_self_insert()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $function$
  begin
    if auth.uid() is null or public.is_admin() then return new; end if;
    new.created_at := now();
    new.decided_at := null;
    new.decided_by_user_id := null;
    new.rejection_reason := null;
    new.is_team_captain := false;
    new.team_name := null;
    new.team_request_id := null;
    new.brought_by_user_id := null;
    return new;
  end;
$function$;

comment on function public.guard_game_registration_requests_self_insert() is
  '#3192 (0280): a signed-in non-admin who asks to join a game sets the game, themself and the message. Times, the decision, the team and the host are the server''s.';

create trigger guard_game_registration_requests_self_insert
  before insert on public.game_registration_requests
  for each row execute function public.guard_game_registration_requests_self_insert();

-- Trigger functions are not callable as RPCs (0137).
revoke execute on function public.guard_group_join_requests_self_update() from public, anon, authenticated;
revoke execute on function public.guard_game_registration_requests_self_update() from public, anon, authenticated;
revoke execute on function public.guard_game_registration_requests_self_insert() from public, anon, authenticated;

-- ── decide_join_request: 0105's function with a row lock ────────────────────
-- Everything but `for update` is 0105. The grants stay (create or replace).
create or replace function public.decide_join_request(p_request_id uuid, p_approve boolean)
  returns text
  language plpgsql security definer set search_path = ''
  as $$
  declare
    v_uid    uuid := auth.uid();
    v_group  uuid;
    v_user   uuid;
    v_status public.registration_request_status;
    v_cap    int;
    v_valid  timestamptz;
    v_count  int;
  begin
    select group_id, user_id, status
      into v_group, v_user, v_status
      from public.group_join_requests
      where id = p_request_id
      -- 0280: one answer at a time; the second reads what the first decided.
      for update;
    if v_group is null then
      raise exception 'request_not_found';
    end if;
    if not public.is_group_admin(v_group) then
      raise exception 'not_authorized';
    end if;
    if v_status <> 'pending' then
      raise exception 'already_decided';
    end if;
    if p_approve then
      select member_cap, valid_until into v_cap, v_valid
        from public.groups where id = v_group;
      -- Frossen klubb / utløpt avtale (#50): blokkér godkjenning.
      if v_valid is not null and v_valid < now() then
        return 'club_expired';
      end if;
      -- #660: tell aktive medlemmer + åpne, ikke-utløpte invitasjoner —
      -- speilet etter add_club_member_by_email (0099) for konsistens.
      -- Uten dette kan klubben overstige member_cap via join-forespørsels-
      -- stien mens en åpen invitasjon teller på e-post-stien.
      if v_cap is not null then
        select
          (select count(*) from public.group_members where group_id = v_group)
          + (select count(*) from public.club_invitations
               where group_id = v_group
                 and accepted_at is null
                 and expires_at > now())
          into v_count;
        if v_count >= v_cap then
          return 'club_full';
        end if;
      end if;
      insert into public.group_members (group_id, user_id, role)
      values (v_group, v_user, 'member')
      on conflict (group_id, user_id) do nothing;
      update public.group_join_requests
        set status = 'approved', decided_at = now(), decided_by_user_id = v_uid
        where id = p_request_id;
      return 'approved';
    else
      update public.group_join_requests
        set status = 'rejected', decided_at = now(), decided_by_user_id = v_uid
        where id = p_request_id;
      return 'rejected';
    end if;
  end $$;
