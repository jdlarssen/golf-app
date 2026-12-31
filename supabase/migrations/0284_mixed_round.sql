-- 0284_mixed_round.sql
-- Byttelag (#3209): four players on one scorecard, 18 holes in parts, and each
-- part has its own game and its own teams. Every player collects points alone.
--
-- It is an ordinary round with a new game mode. Nothing new is stored:
--   * the seat 1-4 is game_players.team_number
--   * the parts, the points and the rules are games.mode_config
--   * the points are worked out from the scorecard, never written
-- So there is no new column, policy or trigger. The rules from before cover the
-- writes: only the creator or an admin updates a round, and a player cannot move
-- their own seat (guard_game_players_self_update).
--
-- Needs 0281 and 0282 in the same database: it widens the CHECK from 0281 and
-- the two guards from 0282. Independent of 0279, 0280 and 0283.
--
-- Order against prod: this file right before the merge. The format starts OFF
-- (is_active = false), and both wizards list only formats that are on. The code
-- from before shows it one place: as a raw key on the admin page for formats.
-- The other way round, the migration gate is red until the file is applied.
--
-- Locks: ACCESS EXCLUSIVE on games until commit, since the CHECK is validated
-- against every row and the trigger is made anew. game_players is not locked.
-- Writes no row in games or game_players.
--
-- The guards keep their names and their tokens (mini_cup_needs_four_seats and
-- mini_cup_roster_locked). The code already knows them
-- (lib/games/miniCupGuard.ts), so both formats share the texts.

-- Everybody who reads a game would wait behind us while we wait for the lock.
-- With this the apply is aborted instead, and nothing is changed. It holds only
-- when the whole file runs as one transaction.
set local lock_timeout = '3s';

-- ── 1. The game mode ─────────────────────────────────────────────────────────
-- The 23 modes from 0281 plus mixed_round. games_hole_range_modes (0274) stays
-- as it is: the round always has 18 holes.
alter table public.games
  drop constraint games_game_mode_check;

alter table public.games
  add constraint games_game_mode_check check (
    game_mode in (
      'stableford',
      'best_ball',
      'texas_scramble',
      'solo_strokeplay',
      'singles_matchplay',
      'fourball_matchplay',
      'foursomes_matchplay',
      'wolf',
      'nassau',
      'skins',
      'modified_stableford',
      'bingo_bango_bongo',
      'nines',
      'round_robin',
      'acey_deucey',
      'ambrose',
      'florida_scramble',
      'shamble',
      'patsome',
      'greensome_matchplay',
      'chapman_matchplay',
      'gruesome_matchplay',
      'mini_cup',
      'mixed_round'
    )
  );

-- ── 2. The catalogue ─────────────────────────────────────────────────────────
insert into public.formats (slug, icon_key, scoring_module, is_active, is_cup_eligible) values
  ('mixed_round', 'mixed_round', '@/lib/scoring/modes/mixedRound', false, false);

insert into public.format_intent_mapping (format_slug, intent, is_visible, is_primary, sort_order) values
  ('mixed_round', 'kompis', true, false, 106);

-- ── 3. The start ─────────────────────────────────────────────────────────────
-- The function from 0282 is unchanged. Only the trigger lets one more format in.
drop trigger guard_mini_cup_start on public.games;

create trigger guard_mini_cup_start
  before insert or update of status, game_mode on public.games
  for each row
  when (new.game_mode in ('mini_cup', 'mixed_round'))
  execute function public.guard_mini_cup_start();

comment on function public.guard_mini_cup_start() is
  '#3199 (0282), #3209 (0284): BEFORE INSERT OR UPDATE OF status, game_mode on '
  'games. A round is a started minicup or mixed_round only when its active '
  'players hold seat 1, 2, 3 and 4, one each. Every writer. Raises P0001 '
  'mini_cup_needs_four_seats for both formats.';

-- ── 4. The roster of a started round ─────────────────────────────────────────
-- The body from 0282 with one line changed: which formats the lock is for. The
-- trigger is unchanged. A withdrawal and its undo write withdrawn_at only, so
-- they pass. mixed_round has both on its screens.
create or replace function public.guard_mini_cup_roster()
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

    -- The lock is the point: see the header of 0282. Other formats match no row
    -- and take none. A game that is being deleted is gone here, so its players
    -- go with it.
    for v_status in
      select g.status
        from public.games g
       where g.id in (old.game_id, new.game_id)
         and g.game_mode in ('mini_cup', 'mixed_round')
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
  '#3199 (0282), #3209 (0284): BEFORE INSERT, DELETE or a seat change on '
  'game_players. Once a minicup or a mixed_round has started, its four rows and '
  'their seats stand. withdrawn_at passes: a minicup has no withdrawal on any '
  'screen, a mixed_round has one and its undo. Before the start it share-locks '
  'the game row, so a roster write and the start never overlap. Every writer. '
  'Raises P0001 mini_cup_roster_locked for both formats.';

-- `create or replace` keeps the grants from 0282. Said again so the file stands
-- on its own.
revoke execute on function public.guard_mini_cup_roster() from public, anon, authenticated;
