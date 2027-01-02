import type { GameMode } from '@/lib/scoring/modes/types';
import { isSingleFlightGame } from './flightScope';

/**
 * #2570: a guest (`users.is_guest`) cannot log in, and the organiser's pages
 * have no score entry, so a round where every chosen player is a guest has
 * nobody who can enter scores. The owner's choice (C, 18.10): «Man bør jo kun
 * melde på gjester hvis man selv også er meldt på» — such a round stops,
 * whatever the signup mode. This is the rule's one home: the wizard's
 * publish gate and «Klar?» row (`useGameFormState`, `readyChecklist`) and the
 * publish actions (`createGameInternal`, `updateGameInternal`) all read it.
 *
 * - `none`: no players chosen, at least one player with an account, or an
 *   e-mail invitation (the invited person gets an account).
 * - `block`: every chosen player is a guest. Publishing is refused.
 *
 * Pure, no server imports: the client and the server actions both import it.
 */
export type GuestOnlyVerdict = 'none' | 'block';

export function guestOnlyRoster({
  playerIds,
  guestIds,
  inviteEmailCount,
}: {
  playerIds: readonly string[];
  guestIds: ReadonlySet<string>;
  inviteEmailCount: number;
}): GuestOnlyVerdict {
  if (playerIds.length === 0 || inviteEmailCount > 0) return 'none';
  return playerIds.every((id) => guestIds.has(id)) ? 'block' : 'none';
}

/** The teams, or in best ball the flights, where nobody has an account. */
export type GuestOnlyGroups = { unit: 'team' | 'flight'; numbers: number[] };

/**
 * #3174: who enters strokes follows the flight, so a flight with only guests has
 * nobody who can. A warning on «Klar?», never a stop: the organiser may be waiting
 * for a player. `null` when there is nothing to say, as in a round where everybody
 * enters for everybody (`isSingleFlightGame`).
 *
 * The organiser moves players between flights in best ball only. In every other
 * format with teams the teams are named, since those are what the organiser sets.
 * On the start list the organiser moves players between flights in every format it has,
 * so it passes `unit`.
 */
export function guestOnlyGroups({
  gameMode,
  players,
  guestIds,
  unit = gameMode === 'best_ball' ? 'flight' : 'team',
}: {
  gameMode: GameMode;
  /** The rows the wizard sends, so the groups are the ones that are stored. */
  players: readonly { user_id: string; team_number: number | null; flight_number: number | null }[];
  guestIds: ReadonlySet<string>;
  unit?: GuestOnlyGroups['unit'];
}): GuestOnlyGroups | null {
  if (isSingleFlightGame(gameMode, players.map((p) => ({ ...p, withdrawn_at: null })))) return null;
  const withAccount = new Set(players.filter((p) => !guestIds.has(p.user_id)).map((p) => p.flight_number));
  const numbers = players
    .filter((p) => p.flight_number !== null && !withAccount.has(p.flight_number))
    .map((p) => (unit === 'flight' ? p.flight_number : p.team_number))
    .filter((n) => n !== null);
  return numbers.length > 0 ? { unit, numbers: [...new Set(numbers)].sort((a, b) => a - b) } : null;
}
