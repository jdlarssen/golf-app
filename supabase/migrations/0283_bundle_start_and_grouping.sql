-- 0283_bundle_start_and_grouping.sql
-- A round and the matches that read its strokes start together, and share one
-- player list (#3174).
--
-- The start of such a round freezes every handicap and starts its matches. A
-- player's side and flight belong to the round and all its matches. The server
-- does both for all of them; a client writes one row at a time. So, for a
-- signed-in organiser:
--
--   A. a game in a bundle is started by the server only.
--   E. side and flight in a bundle are changed by the server only.
--
-- Which games are in a bundle has two homes: `inBundle` in
-- lib/games/roundBundle.ts and game_in_bundle here.
-- lib/games/roundBundleDbRule.test.ts holds them alike.
--
-- Safe before and after the code of PR 7 and PR 8 of #3174. It needs 0274 and
-- what is older, and does not depend on 0277 to 0282.
--
-- For the app builds already in the stores:
--   * the iPhone build 1.1.0 (3) cannot start a cup round after this. The
--     organiser starts it on the web.
--   * older builds cannot move a player's side or flight in a bundle after this.
--
-- The file changes no rows and adds no columns.

-- `create trigger` waits for open writes to games and game_players, and everybody
-- else would wait behind us. With this the apply is aborted instead, and nothing
-- is changed. It holds only when the whole file runs as one transaction.
set local lock_timeout = '3s';

-- ── Is this game in a bundle? ───────────────────────────────────────────────
-- A round card, a match that reads a round, or a cup game that a match reads.
-- A round without a cup is an ordinary game. The index is
-- games_source_game_id_idx (0151).
create function public.game_in_bundle(p_game_id uuid)
 returns boolean
 language sql
 stable
 set search_path = ''
as $function$
  select exists (
    select 1
      from public.games g
     where g.id = p_game_id
       and (
         g.is_round_card
         or g.source_game_id is not null
         or (g.tournament_id is not null
             and exists (select 1 from public.games m where m.source_game_id = g.id))
       )
  );
$function$;

comment on function public.game_in_bundle(uuid) is
  '#3174 (0283): a round with matches that read its strokes, or one of the matches. Mirrors inBundle.';

revoke all on function public.game_in_bundle(uuid) from public, anon, authenticated;

-- ── A. The start ────────────────────────────────────────────────────────────
-- Security definer: the matches may belong to somebody else, and the caller's
-- own view must not decide the answer.
create function public.guard_games_bundle_start()
 returns trigger
 language plpgsql
 security definer
 set search_path = ''
as $function$
  begin
    if auth.uid() is null or public.is_admin() then
      return new;
    end if;
    if public.game_in_bundle(new.id) then
      raise exception
        'A cup round and its matches are started by the server (games.status)'
        using errcode = 'insufficient_privilege';
    end if;
    return new;
  end;
$function$;

revoke all on function public.guard_games_bundle_start() from public, anon, authenticated;

create trigger guard_games_bundle_start
  before update of status on public.games
  for each row
  when (new.status = 'active' and old.status is distinct from new.status)
  execute function public.guard_games_bundle_start();

-- ── E. Side and flight ──────────────────────────────────────────────────────
-- For a change of a row that stands. The players are added when the cup round is
-- made, by the organiser's own client.
create function public.guard_game_players_bundle_grouping()
 returns trigger
 language plpgsql
 security definer
 set search_path = ''
as $function$
  begin
    if auth.uid() is null or public.is_admin() then
      return new;
    end if;
    if public.game_in_bundle(old.game_id) then
      raise exception
        'Side and flight in a cup round are changed by the server (game_players.team_number, flight_number)'
        using errcode = 'insufficient_privilege';
    end if;
    return new;
  end;
$function$;

revoke all on function public.guard_game_players_bundle_grouping() from public, anon, authenticated;

create trigger guard_game_players_bundle_grouping
  before update of team_number, flight_number on public.game_players
  for each row
  when (new.team_number is distinct from old.team_number
        or new.flight_number is distinct from old.flight_number)
  execute function public.guard_game_players_bundle_grouping();
