-- 0287_approved_card_opened_by_organiser.sql
-- Once a card is approved, only the one who made the round, or an administrator,
-- opens it again.
--
-- The rule: on an approved card, the player and the others in the group cannot
-- change the delivery, the approval or the reason it was sent back with. The
-- organiser opens it with «Åpne for redigering», and then it can be corrected,
-- delivered and approved as before.
--
-- Two parts, for the two ways in:
--   1. A trigger, for a signed-in player who writes the row.
--   2. reject_shared_card, for the server's rejection of a card the team shares.
--      The trigger lets the server through, so the rule stands in the write.
--
-- What stays as it is:
--   • A card that waits for approval is sent back by someone in the group.
--   • A card the whole team shares is opened for the whole team at once, a
--     teammate's approved card too (#2213). The card that was sent back decides.
--   • In a simulator league the marker answers through the server (0220).
--   • Deleting an account withdraws the player as the service role (0174).
--   • Every other column on the row keeps its own rule.
--
-- A trigger of its own, like 0220 and 0251: `guard_game_players_self_update`
-- (latest body: 0191) is neither replaced nor copied here, and a rollback is
-- one drop. `submitted_by_user_id` and `approved_by_user_id` are not watched
-- here: the triggers in 0191 already keep them for a signed-in caller as long
-- as the delivery and the approval stand.
--
-- Order against prod: this file BEFORE the code that calls reject_shared_card.
-- Without the function that code answers with an error when a shared team card is
-- sent back, and nothing is written; everything else works. The code that is live
-- does not call it and works with this file in place. No row changes. The file can
-- be run twice.
--
-- App builds already in the stores: the iPhone build 1.1.0 (3) sends a card back
-- with the player's own login, one card at a time. On an approved card the trigger
-- refuses it, nothing is written, and the app shows the English text from here. The
-- Android build 1.1.0 (3) and builds from 1.2.0 (4) ask the server instead.

-- `create trigger` locks the table. If an open transaction holds it, the apply
-- is aborted instead of making every read and write of game_players wait. Holds
-- only when the whole file runs as one transaction, as in 0279 and 0286.
set local lock_timeout = '3s';

create or replace function public.guard_game_players_approved_card()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
  declare
    v_uid uuid := auth.uid();
  begin
    -- The server (service role) and a global admin pass.
    if v_uid is null or public.is_admin() then
      return new;
    end if;

    -- The one who made the round passes, on every card in it. Read from the
    -- game the row is IN, as the other guards do.
    if exists (
      select 1 from public.games g
       where g.id = old.game_id and g.created_by = v_uid
    ) then
      return new;
    end if;

    raise exception
      'An approved scorecard is opened by the one who made the round (game_players.approved_at)'
      using errcode = 'insufficient_privilege';  -- SQLSTATE 42501
  end;
$$;

comment on function public.guard_game_players_approved_card() is
  'BEFORE UPDATE on game_players, only for an approved card whose delivery, '
  'approval or rejection reason changes (the WHEN clause of the trigger): '
  'refuses everyone but the game''s creator, a global admin and the service '
  'role. Works next to guard_game_players_self_update (0191).';

revoke execute on function public.guard_game_players_approved_card() from public, anon, authenticated;

drop trigger if exists guard_game_players_approved_card on public.game_players;
create trigger guard_game_players_approved_card
  before update on public.game_players
  for each row
  when (old.approved_at is not null
        and (new.submitted_at, new.approved_at, new.rejection_reason)
            is distinct from (old.submitted_at, old.approved_at, old.rejection_reason))
  execute function public.guard_game_players_approved_card();

-- ── A card the team shares, sent back by the server ──────────────────────────
-- One transaction: the round and the cards are locked, the card is read, and the
-- whole team is opened. So an approval comes either before this, and then nothing is
-- opened, or after it, and then it meets an open card. After a finish nothing is
-- opened either. The other way round is not covered: a finish does not read the
-- cards again when it sets the status.
--
-- p_user_ids: the cards that share the ball, p_player_id among them
-- (`sharedCardUserIds` in lib/games/scoreOwner.ts, the one home of that rule).
-- Who may send a card back is checked by the caller.
--
-- Gives the cards it opened. It never comes back empty: when nothing is opened it
-- raises P0001, with the reason as the message:
--   game_not_active · card_not_found · card_open · card_approved
create or replace function public.reject_shared_card(
  p_game_id uuid,
  p_player_id uuid,
  p_user_ids uuid[],
  p_reason text
)
  returns table (user_id uuid)
  language plpgsql
  security invoker
  set search_path to ''
as $$
  #variable_conflict use_column
  declare
    v_card record;
  begin
    -- Held until the end: this opens no card in a finished round. A finish that
    -- waits for the lock goes on afterwards, without reading the cards again.
    perform 1 from public.games g
      where g.id = p_game_id and g.status = 'active'
      for share;
    if not found then
      raise exception 'game_not_active';
    end if;

    -- In a fixed order, so two rejections on one team wait for each other.
    perform 1 from public.game_players gp
      where gp.game_id = p_game_id and gp.user_id = any (p_user_ids)
      order by gp.user_id
      for update;

    select gp.submitted_at, gp.approved_at into v_card
      from public.game_players gp
     where gp.game_id = p_game_id
       and gp.user_id = p_player_id
       and gp.user_id = any (p_user_ids);
    if not found then
      raise exception 'card_not_found';
    elsif v_card.submitted_at is null then
      raise exception 'card_open';
    elsif v_card.approved_at is not null then
      raise exception 'card_approved';
    end if;

    return query
      update public.game_players gp
         set submitted_at = null,
             approved_at = null,
             approved_by_user_id = null,
             rejection_reason = p_reason
       where gp.game_id = p_game_id
         and gp.user_id = any (p_user_ids)
         and gp.submitted_at is not null
      returning gp.user_id;
  end;
$$;

comment on function public.reject_shared_card(uuid, uuid, uuid[], text) is
  'Sends back a scorecard a team shares and opens every card in p_user_ids, in '
  'one transaction. Only while the round is active and the card p_player_id '
  'waits for approval; otherwise raises P0001. Service role only: the caller '
  'checks who asks.';

revoke execute on function public.reject_shared_card(uuid, uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.reject_shared_card(uuid, uuid, uuid[], text) to service_role;
