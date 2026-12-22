-- 0274_games_hole_range_round_card_match_points.sql
-- =============================================================================
-- #3174 part 1 - cup rounds built from matches on any stretch of holes.
--
--   1. games.hole_from / hole_to: the holes a match counts, 1-18. Every old
--      row is filled from hole_segment.
--   2. games.hole_segment stays for old readers. It gets the value 'range' for
--      a stretch that is not the round or a half, and a CHECK binds it to the
--      two columns.
--   3. games.is_round_card: the one scorecard a group keeps for the round. It
--      is the host the matches read, and never a cup match itself.
--   4. games.cup_win_points / cup_tie_points: what this match is worth. NULL =
--      the cup's own value (tournaments.win_points / tie_points).
--
-- TS counterparts (trap #4): lib/scoring/holeSegment.ts (the segment names and
-- their holes), supportsHoleSegment in lib/scoring/modes/types.ts (the game
-- modes) and lib/cup/pointsToWin.ts (the points). lib/scoring/modes/
-- holeSegmentDbCheck.test.ts and lib/cup/pointsToWin.test.ts read this file.
--
-- DIRECTION: additive. Apply BEFORE the code: the code selects the new columns.
-- Code from before this migration keeps working against it: the trigger in
-- part 5 fills the holes for an insert that only knows hole_segment.
-- =============================================================================

-- ── 1. The columns ──────────────────────────────────────────────────────────
alter table public.games
  add column hole_from smallint not null default 1,
  add column hole_to smallint not null default 18,
  add column is_round_card boolean not null default false,
  add column cup_win_points numeric null,
  add column cup_tie_points numeric null;

comment on column public.games.hole_from is
  '#3174 (0274): første hull kampen teller. 1-18.';
comment on column public.games.hole_to is
  '#3174 (0274): siste hull kampen teller. 1-18, aldri før hole_from.';
comment on column public.games.is_round_card is
  '#3174 (0274): rundekortet, det ene scorekortet gruppa fører for en cuprunde. Kampene leser slagene herfra via source_game_id. Teller aldri selv i cupstillingen.';
comment on column public.games.cup_win_points is
  '#3174 (0274): poeng for seier i denne kampen. NULL = tournaments.win_points.';
comment on column public.games.cup_tie_points is
  '#3174 (0274): poeng til hvert lag når denne kampen deles. NULL = tournaments.tie_points.';

-- ── 2. Old rows ─────────────────────────────────────────────────────────────
update public.games set hole_to = 9 where hole_segment = 'front9';
update public.games set hole_from = 10 where hole_segment = 'back9';

-- ── 3. The holes ────────────────────────────────────────────────────────────
alter table public.games
  add constraint games_hole_range_valid check (
    hole_from >= 1 and hole_from <= hole_to and hole_to <= 18
  );

alter table public.games
  drop constraint games_hole_segment_valid;
alter table public.games
  add constraint games_hole_segment_valid check (
    hole_segment in ('full', 'front9', 'back9', 'range')
  );

alter table public.games
  add constraint games_hole_segment_matches_range check (
    hole_segment = case
      when hole_from = 1 and hole_to = 18 then 'full'
      when hole_from = 1 and hole_to = 9 then 'front9'
      when hole_from = 10 and hole_to = 18 then 'back9'
      else 'range'
    end
  );

-- The game modes that can count fewer than 18 holes: the list from 0152, now
-- read against the holes instead of the segment name.
alter table public.games
  drop constraint games_hole_segment_matchplay_only;
alter table public.games
  add constraint games_hole_range_modes check (
    (hole_from = 1 and hole_to = 18)
    or game_mode in (
      'singles_matchplay',
      'fourball_matchplay',
      'foursomes_matchplay',
      'greensome_matchplay',
      'chapman_matchplay',
      'gruesome_matchplay',
      'best_ball'
    )
  );

-- ── 4. The round card and the points ────────────────────────────────────────
alter table public.games
  add constraint games_round_card_shape check (
    not is_round_card
    or (
      tournament_id is not null
      and source_game_id is null
      and hole_from = 1
      and hole_to = 18
    )
  );

-- One decimal, as 0257 on the cup. `< 'Infinity'` also keeps NaN out: numeric
-- sorts NaN above every number, so `> 0` alone would let it through.
alter table public.games
  add constraint games_cup_win_points_valid check (
    cup_win_points > 0
    and cup_win_points < 'Infinity'::numeric
    and cup_win_points = round(cup_win_points, 1)
  ),
  add constraint games_cup_tie_points_valid check (
    cup_tie_points >= 0
    and cup_tie_points < 'Infinity'::numeric
    and cup_tie_points = round(cup_tie_points, 1)
  );

-- ── 5. Two writes the CHECKs above would otherwise refuse ───────────────────
--
--   INSERT: code from before 0274 writes hole_segment = 'front9' / 'back9' and
--     leaves the holes at 1-18. The segment name says which holes it means.
--   UPDATE: deleting a cup sets games.tournament_id to NULL on the rounds that
--     were played (ON DELETE SET NULL). A round card without its cup is an
--     ordinary stroke play round, so the flag goes with the cup. Without this
--     games_round_card_shape would stop the cup from being deleted.
create function public.games_keep_hole_range_shape()
returns trigger
language plpgsql
set search_path = ''
as $function$
  begin
    if tg_op = 'INSERT' then
      if new.hole_from = 1 and new.hole_to = 18 then
        if new.hole_segment = 'front9' then
          new.hole_to := 9;
        elsif new.hole_segment = 'back9' then
          new.hole_from := 10;
        end if;
      end if;
    elsif old.tournament_id is not null and new.tournament_id is null then
      new.is_round_card := false;
    end if;
    return new;
  end;
  $function$;

revoke all on function public.games_keep_hole_range_shape() from public, anon, authenticated;

create trigger games_keep_hole_range_shape
  before insert or update of tournament_id on public.games
  for each row execute function public.games_keep_hole_range_shape();
