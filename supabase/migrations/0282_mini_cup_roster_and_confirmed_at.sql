-- 0282: a started minicup always has four seats, and the database sets the time
-- a player confirmed (#3199).
--
-- Order against prod: safe BEFORE and AFTER the app code, and on its own. The
-- code reads no new column. Without the code a refusal still says something
-- true, only less exact («Klarte ikke å oppdatere spillerne. Prøv igjen.»).
-- App builds already out: rules 1 and 2 concern minicups only, and no such
-- build can make one. Rule 3 refuses nothing: the client's stamp is replaced,
-- so every build keeps confirming the way it does.
-- Independent of 0281: without that file no row has game_mode 'mini_cup', and
-- rules 1 and 2 never fire. Creates its own functions and triggers and replaces
-- none. Writes no row.
--
-- 1. games: a minicup that is started, or a started round that becomes one, has
--    players still in it who hold seat 1, 2, 3 and 4, one each. This holds
--    however it gets there: the status, the format or the row as it is added.
--    Reopening a finished minicup is no start.
-- 2. game_players: once a minicup has started, no row is added or removed and no
--    seat changes hands. The format has no withdrawal, on the web or in the
--    app: withdrawn_at is set after the start only by an account that is
--    deleted (anonymize_user) or by a direct write. The seat stands then too.
--    Before the start the same trigger takes a share lock on the game row. The
--    start's own update waits for that lock and then counts the seats, so a
--    roster write and the start always come one after the other, never half of
--    each.
-- 3. accepted_at from a signed-in user: the first stamp is the server's clock,
--    and a later one leaves it as it is. The free seats are filled in the order
--    the players confirmed, so the time must not be the player's to pick. An
--    admin who writes someone else's row picks the time; on their own row not.
--
-- Rules 1 and 2 bind every writer, the service role and admins too: the start,
-- the guest rows and the rollback of an edit are the service role's writes.
-- Both raise P0001 with a fixed token (as 0193): mini_cup_needs_four_seats and
-- mini_cup_roster_locked. The clients turn them into sentences.
--
-- Left open on purpose. No screen leads to any of them:
-- - A fifth row that was withdrawn at the start can be brought back afterwards,
--   by a write straight to the database.
-- - Rule 1 counts the players still in it; the engine reads every seat. A
--   withdrawn player who kept a seat number would be read next to the four.
-- - A started minicup can be turned into another format, and its roster is then
--   under that format's rules. Rule 1 asks again if it is turned back.
-- One case comes from ordinary screens: a player who leaves a planned minicup
-- while the organiser deletes it can make one of the two fail (deadlock).
-- Nothing wrong is stored.

-- ── 1. The start ─────────────────────────────────────────────────────────────
create function public.guard_mini_cup_start()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
  begin
    if new.status not in ('active', 'finished') then
      return new;
    end if;
    if tg_op = 'UPDATE'
       and old.game_mode is not distinct from new.game_mode
       and old.status in ('active', 'finished') then
      return new;
    end if;

    if (select array_agg(gp.team_number::int order by gp.team_number)
          from public.game_players gp
         where gp.game_id = new.id
           and gp.withdrawn_at is null) is distinct from array[1, 2, 3, 4] then
      raise exception 'mini_cup_needs_four_seats' using errcode = 'P0001';
    end if;
    return new;
  end;
$$;

comment on function public.guard_mini_cup_start() is
  '#3199 (0282): BEFORE INSERT OR UPDATE OF status, game_mode on games. A round '
  'is a started minicup only when its active players hold seat 1, 2, 3 and 4, '
  'one each. Every writer. Raises P0001 mini_cup_needs_four_seats.';

revoke execute on function public.guard_mini_cup_start() from public, anon, authenticated;

create trigger guard_mini_cup_start
  before insert or update of status, game_mode on public.games
  for each row
  when (new.game_mode = 'mini_cup')
  execute function public.guard_mini_cup_start();

-- ── 2. The roster of a started minicup ───────────────────────────────────────
create function public.guard_mini_cup_roster()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
  declare
    v_status public.game_status;
  begin
    if tg_op = 'UPDATE'
       and new.team_number is not distinct from old.team_number
       and new.game_id = old.game_id
       and new.user_id = old.user_id then
      return new;
    end if;

    -- An upsert of a row that is there runs this trigger as an INSERT first.
    -- The UPDATE that follows is the one that decides.
    if tg_op = 'INSERT' and exists (
      select 1 from public.game_players gp
       where gp.game_id = new.game_id and gp.user_id = new.user_id
    ) then
      return new;
    end if;

    -- The lock is the point: see the header. Other formats match no row and
    -- take none. A game that is being deleted is gone here, so its players go
    -- with it.
    for v_status in
      select g.status
        from public.games g
       where g.id in (old.game_id, new.game_id)
         and g.game_mode = 'mini_cup'
         for share
    loop
      if v_status in ('active', 'finished') then
        raise exception 'mini_cup_roster_locked' using errcode = 'P0001';
      end if;
    end loop;

    return coalesce(new, old);
  end;
$$;

comment on function public.guard_mini_cup_roster() is
  '#3199 (0282): BEFORE INSERT, DELETE or a seat change on game_players. Once a '
  'minicup has started its four rows and their seats stand. The format has no '
  'withdrawal: after the start only a deleted account or a direct write sets '
  'withdrawn_at, and that passes here. Before the start it share-locks the game row, so a roster '
  'write and the start never overlap. Every writer. Raises P0001 '
  'mini_cup_roster_locked.';

revoke execute on function public.guard_mini_cup_roster() from public, anon, authenticated;

create trigger guard_mini_cup_roster
  before insert or delete or update of team_number, game_id, user_id on public.game_players
  for each row execute function public.guard_mini_cup_roster();

-- ── 3. When a player confirmed ───────────────────────────────────────────────
create function public.set_game_players_accepted_at()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
  begin
    -- The service role stamps with the server's clock already. Clearing the
    -- stamp is guard_game_players_system_columns' matter.
    if auth.uid() is null or new.accepted_at is null then
      return new;
    end if;
    if new.user_id <> auth.uid() and public.is_admin() then
      return new;
    end if;
    if tg_op = 'UPDATE' and old.accepted_at is not null then
      new.accepted_at := old.accepted_at;
    else
      new.accepted_at := now();
    end if;
    return new;
  end;
$$;

comment on function public.set_game_players_accepted_at() is
  '#3199 (0282): BEFORE INSERT OR UPDATE OF accepted_at on game_players, for a '
  'signed-in user. The first confirmation gets the server''s time and later '
  'stamps do not move it. An admin picks the time on another player''s row. '
  'Refuses nothing.';

revoke execute on function public.set_game_players_accepted_at() from public, anon, authenticated;

create trigger set_game_players_accepted_at
  before insert or update of accepted_at on public.game_players
  for each row execute function public.set_game_players_accepted_at();
