import type { GameMode } from '@/lib/scoring/modes/types';
import { finishedCupBlocksPlay } from '@/lib/cup/finishedCup';
import {
  isPlayOnChoicePending,
  readWithdrawalPlayOn,
  resolveCupMatchWithdrawal,
  type CupWithdrawalInput,
} from '@/lib/cup/cupWithdrawalOutcome';
import { getRatingForGender, playerTee, type TeeBoxRatings, type TeeGender } from './teeRating';
import { isMatchplayMode, isSideRosterComplete } from './matchplaySides';
import {
  expectedTeamSize,
  needsTeamAssignment,
  readShambleCount,
  unevenTeamNumbers,
} from './teamScope';
import { needsFlightAssignment } from './flightScope';
import { startPlayerCountRange, type StartCountMode } from './startPlayerCount';
import type { StartBlockReason } from './startBlockReasons';

/**
 * Why a scheduled game cannot start (#2204). The start's guards, as one pure
 * function: `startScheduledGameCore` calls it before it writes anything, and
 * the game pages and the app call it to say why a round is stuck without
 * starting it.
 *
 * Import-pure on purpose (no `server-only`, no Next, no `Intl`/`crypto`): the
 * React Native app imports it by path, like the guard modules below.
 */

/** One `game_players` row, reduced to what the guards read. */
export type StartBlockRosterRow = {
  userId: string;
  teeGender: TeeGender;
  teamNumber: number | null;
  flightNumber: number | null;
  withdrawnAt: string | null;
  /**
   * The row's `users` row was read. The handicap freeze skips a row without
   * one (the FK should prevent it), so the rating check skips it too.
   */
  hasUser: boolean;
  /**
   * #3105: the rating-sets of the player's own tee (`game_players.tee_box_id`).
   * Null or absent = the round's tee.
   */
  tee?: TeeBoxRatings | null;
};

export type StartBlockInput = {
  gameMode: string;
  /** `games.mode_config`, raw. Read defensively by the guards. */
  modeConfig: unknown;
  /** `games.is_round_card` (#3174): the group's scorecard, and no match. */
  isRoundCard: boolean;
  teeBoxId: string | null;
  tee: TeeBoxRatings | null;
  tournamentId: string | null;
  /** The cup's status. `null` = not in a cup, or the caller cannot read it. */
  tournamentStatus: string | null;
  scheduledTeeOffAt: string | null;
  /** #3174: an active player is in no match. Absent = not read (the app). */
  playerOutsideMatches?: boolean;
  /** #3174: the round this match reads has not started. Absent = not read (the app). */
  waitsForRound?: boolean;
  /** Every row, withdrawn ones included. */
  roster: StartBlockRosterRow[];
  /** Active players whose profile is not finished (`incomplete_profile_ids`). */
  pendingUserIds: string[];
};

export type StartBlock = {
  reason: StartBlockReason;
  /** #969 / #2071: set only for `rotation_player_count`. */
  rotationMode?: StartCountMode;
  rotationActiveCount?: number;
  /** #2207: set only for `pending_players`. Ids, never e-post. */
  pendingUserIds?: string[];
};

type WithdrawalGame = Pick<StartBlockInput, 'gameMode' | 'modeConfig' | 'isRoundCard' | 'tournamentId' | 'scheduledTeeOffAt'> & {
  roster: readonly Pick<StartBlockRosterRow, 'userId' | 'teamNumber' | 'withdrawnAt'>[];
};

const withdrawalInput = (game: WithdrawalGame): CupWithdrawalInput => ({
  status: 'scheduled',
  gameMode: game.gameMode,
  scheduledTeeOffAt: game.scheduledTeeOffAt,
  playOn: readWithdrawalPlayOn(game.modeConfig),
  players: game.roster
    .filter((r) => r.teamNumber === 1 || r.teamNumber === 2)
    .map((r) => ({ userId: r.userId, side: r.teamNumber as 1 | 2, withdrawnAt: r.withdrawnAt })),
});

/**
 * Will a withdrawal keep this game from ever starting? A cup match is decided by
 * the withdrawal rule (#1814). A round card (#3174) is the scorecard the group
 * keeps, not a match: its matches are decided one by one, and the card starts
 * for those who are left, so it stays behind only when nobody is.
 */
export function decidedByWithdrawal(game: WithdrawalGame): boolean {
  const { roster } = game;
  if (game.isRoundCard) return roster.length > 0 && roster.every((r) => r.withdrawnAt != null);
  if (!game.tournamentId) return false;
  return resolveCupMatchWithdrawal(withdrawalInput(game)) !== null;
}

/**
 * What a withdrawal means for a game that has not started, as the pages say it
 * (#3174). `play_on_pending`: the organiser has not chosen whether the partner
 * plays alone, so the match may still be played. The choice is made in a cup
 * under way, and not after the round the match reads is finished. The start itself answers `decided_by_withdrawal` to both: app
 * builds in use know that code only.
 */
export function withdrawalStop(
  game: WithdrawalGame,
  cupStatus: string | null | undefined,
  roundStatus?: string | null,
): 'play_on_pending' | 'decided_by_withdrawal' | null {
  if (!decidedByWithdrawal(game)) return null;
  return cupStatus === 'active' && roundStatus !== 'finished' && isPlayOnChoicePending(withdrawalInput(game), game.modeConfig)
    ? 'play_on_pending'
    : 'decided_by_withdrawal';
}

/**
 * The first guard the game fails, in the start's order, or `null` when it can
 * start.
 */
export function startBlockReason(input: StartBlockInput): StartBlock | null {
  const { roster, tournamentId } = input;
  const gameMode = input.gameMode as GameMode;

  // #2214: a finished cup stands, so no match in it starts. Before the tee
  // check on purpose: a match without a tee in a finished cup must give this
  // silent reason, not the structural 'tee_missing' that sends the organiser
  // «auto-start blokkert». It also runs before the withdrawal rule (#1814).
  // A null status means «unknown» and the start goes on as before.
  if (tournamentId && finishedCupBlocksPlay(input.tournamentStatus)) {
    return { reason: 'cup_finished' };
  }
  const tee = input.tee;
  if (!tee || !input.teeBoxId) return { reason: 'tee_missing' };
  if (roster.length === 0) return { reason: 'no_players' };

  // Lagstørrelsen begge lag-vaktene under klassifiserer på — samme helper og
  // samme fallback (1 = solo) som Lag-seksjonen og team-actionene, så «trenger
  // dette spillet lag?» har ett hjem (#1669).
  const teamSize = expectedTeamSize(input.modeConfig as { team_size?: number } | null);

  // #1814: en cup-kamp der noen har trukket seg kan alt være avgjort av
  // konvoluttregelen (halvert / walkover). Da skal den ALDRI starte — poengene
  // utledes av `withdrawn_at` mot tee-off, og kampen står `scheduled` for godt.
  // Sjekken kommer FØR side-vakta under, ellers ville den samme kampen meldt
  // 'incomplete_sides' og utløst «auto-start blokkert»-varselet til arrangøren
  // for noe hen selv bestemte.
  if (decidedByWithdrawal(input)) return { reason: 'decided_by_withdrawal' };
  const playOn = readWithdrawalPlayOn(input.modeConfig);

  // #3174: before the side and team guards. They would ask for a team, and the
  // way out is to take the player off the round.
  if (input.playerOutsideMatches) return { reason: 'player_outside_matches' };

  const rows = roster.map((r) => ({
    user_id: r.userId,
    team_number: r.teamNumber,
    flight_number: r.flightNumber,
    withdrawn_at: r.withdrawnAt,
  }));

  // Matchplay-familien krever eksakt team_size aktive spillere per side
  // (team_number ∈ {1, 2}). Spillere med null team_number eller trukkede
  // spillere blokkerer start. Alle seks matchplay-modi dekkes i ett.
  //
  // #1814: unntaket er en cup-fourball der arrangøren valgte at makkeren
  // spiller alene — da er én aktiv spiller på siden nok. Kom vi hit med det
  // flagget, sa regelen over nettopp at kampen SKAL spilles.
  if (isMatchplayMode(gameMode)) {
    const activeRows = rows.filter((r) => r.withdrawn_at == null);
    const allowSoloSide = playOn && input.gameMode === 'fourball_matchplay';
    if (!isSideRosterComplete(activeRows, teamSize, { allowSoloSide })) {
      return { reason: 'incomplete_sides' };
    }
  }

  // Lag-formater (best ball, scramble-familien, shamble, patsome,
  // par-stableford) må ha alle aktive spillere fordelt på lag før start.
  // Solo-selvpåmelding setter team_number = null, og scoring-computene hopper
  // stille over slike rader — uten denne vakta starter spillet og tavla er tom
  // (#1669). Matchplay dekkes av incomplete_sides over, solo-formater har
  // ingen lag: `needsTeamAssignment` returnerer false for begge.
  if (needsTeamAssignment(gameMode, teamSize, rows)) {
    return { reason: 'unassigned_teams' };
  }

  // #2569: every active team must have a size the format allows — team_size,
  // or one fewer where the format has it (4/4/3 à 4). «Fjern spiller»,
  // self-withdrawal, «bytt lag» and the app's direct writes all bypass the
  // publish validator, and no DB rule counts team sizes, so this is the gate.
  // The pair formats too: a pair left with one player stops the start.
  if (unevenTeamNumbers(gameMode, teamSize, rows, readShambleCount(input.modeConfig)).length > 0) {
    return { reason: 'uneven_teams' };
  }

  // #969 / #2071: the active (non-withdrawn) roster size for every fixed-count
  // format, with the limits from `START_COUNT_RANGES` (#2222: publishing, the
  // wizard and the signup cap read the same numbers). A game with an optional
  // roster at publish (open signup, or a club tournament, #2433) is validated
  // as a draft and the signup cap only prevents "too many", so this really
  // catches "too few". Before the flights (#3199): a round with the wrong number of
  // players is not helped by splitting them. Before the profile check: fail fast.
  const countRange = startPlayerCountRange(input.gameMode);
  if (countRange) {
    const n = roster.filter((r) => r.withdrawnAt == null).length;
    if (n < countRange.min || n > countRange.max) {
      return {
        reason: 'rotation_player_count',
        rotationMode: input.gameMode as StartCountMode,
        rotationActiveCount: n,
      };
    }
  }

  // Store solo-formater (>4 aktive, ikke wolf) må ha alle spillere fordelt i
  // flighter før start. Matchplay og lag-formater er aldri rammet (≤4 aktive,
  // eller flight = side/lag satt av validatorene).
  if (needsFlightAssignment(gameMode, rows)) {
    return { reason: 'unassigned_flights' };
  }

  // #2441: an active player with an unfinished profile holds the round; the
  // handicap is needed from here on. The caller asks `incomplete_profile_ids`
  // about the active rows only.
  if (input.pendingUserIds.length > 0) {
    return { reason: 'pending_players', pendingUserIds: input.pendingUserIds };
  }

  // Every player needs a rating-set for their tee gender on the tee they play
  // from (#3105: their own, else the game's); the start freezes the course
  // handicap from it. Checked last, and before anything is written: the start
  // used to write the Wolf slots first (#2204).
  for (const r of roster) {
    if (!r.hasUser) continue;
    const own = playerTee(r.tee, tee);
    if (!own || !getRatingForGender(own, r.teeGender)) return { reason: 'tee_missing_rating' };
  }

  // #3174: last, so a reason the organiser can fix is said first.
  return input.waitsForRound ? { reason: 'waits_for_round' } : null;
}
