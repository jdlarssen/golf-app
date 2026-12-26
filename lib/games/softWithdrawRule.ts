import { supportsWithdrawal, type CardMode } from '../scoring/modes/types';
import { isFourSeat } from './fourSeats';

/**
 * When a player's withdrawal from a game is the soft kind, which they can also
 * undo (#386): while the game is active, in a format that knows withdrawals. One
 * home for the rule, so the server's answer and the button on the web and in the
 * app cannot disagree. A button shown outside it can only end in `game_locked`.
 *
 * Pure, and imported by the native app by relative path.
 */
export function softWithdrawOpen(game: { status: string; mode: CardMode }): boolean {
  return game.status === 'active' && supportsWithdrawal(game.mode);
}

/**
 * Whether the finish page offers to withdraw a player who has not delivered
 * (#386). Never in a cup (#2752, #3174): the cup has its own withdrawal and counts
 * the strokes of a player who left midway, while the game's own result leaves
 * them out. Read by the two pages on the web, their action and the app.
 */
export function finishWithdrawalOffered(game: { tournamentId: string | null | undefined; mode: CardMode }): boolean {
  return game.tournamentId == null && supportsWithdrawal(game.mode);
}

/**
 * Whether a withdrawal can be undone. Byttelag (#3209) scores four seats, so a
 * player without one has nothing to come back to. Whether they can withdraw is
 * still `softWithdrawOpen`. `seat` is `game_players.team_number`.
 */
export function undoWithdrawOpen(game: { status: string; mode: CardMode; seat: number | null }): boolean {
  return softWithdrawOpen(game) && (game.mode !== 'mixed_round' || isFourSeat(game.seat));
}

/**
 * Why a player cannot be removed once the round has started (#3199). Both codes
 * have a sentence: `roster_locked` tells the organiser to withdraw the player
 * instead, so a format without withdrawals gets `game_locked`.
 */
export function removalLockedCode(mode: CardMode): 'roster_locked' | 'game_locked' {
  return supportsWithdrawal(mode) ? 'roster_locked' : 'game_locked';
}
