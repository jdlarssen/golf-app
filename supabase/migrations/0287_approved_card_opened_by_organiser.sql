-- 0287_approved_card_opened_by_organiser.sql
-- Once a card is approved, only the one who made the round, or an administrator,
-- opens it again.
--
-- The rule: on an approved card, the player and the others in the group cannot
-- change the delivery, the approval or the reason it was sent back with. The
-- organiser opens it with «Åpne for redigering», and then it can be corrected,
-- delivered and approved as before.
--
-- What stays as it is:
--   • A card that waits for approval is sent back by someone in the group.
--   • A card the whole team shares is sent back and opened by the server, for
--     the whole team at once (`rejectSharedCard`, #2213).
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
-- Order against prod: either way round. The code that is live already leaves an
-- approved card alone, or gets a refusal it shows as an error. No row changes.
-- The file can be run twice.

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
