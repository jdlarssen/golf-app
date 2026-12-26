-- 0281_mini_cup.sql
-- Minicup (#3199): four players on one scorecard. Two semifinals in singles
-- match play on holes 1-9, the final and the bronze final on 10-18.
--
-- It is an ordinary round with a new game mode. Nothing new is stored:
--   * the seat 1-4 is game_players.team_number
--   * the matches and the tie rule are games.mode_config
--   * the finals are worked out from the scorecard, never written
-- So there is no new column, policy or trigger. The rules from before cover the
-- writes: only the creator or an admin updates a round ("games creator update",
-- "games admin update"), and a player cannot move their own seat
-- (guard_game_players_self_update).
--
-- The format starts OFF (is_active = false). It is switched on when the app
-- build that can set it up is out.

-- ── 1. The game mode ────────────────────────────────────────────────────────
-- The 22 modes from 0111 plus mini_cup. games_hole_range_modes (0274) stays:
-- a minicup always has 18 holes.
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
      'mini_cup'
    )
  );

-- ── 2. The catalogue ────────────────────────────────────────────────────────
insert into public.formats (slug, icon_key, scoring_module, is_active, is_cup_eligible) values
  ('mini_cup', 'mini_cup', '@/lib/scoring/modes/miniCup', false, false);

insert into public.format_intent_mapping (format_slug, intent, is_visible, is_primary, sort_order) values
  ('mini_cup', 'kompis', true, false, 105);
