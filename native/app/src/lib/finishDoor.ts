// #3174: hvor en match som leser en runde avsluttes.
//
// Leveringene står på runden, aldri på matchen. Skjemaet på matchen ville derfor
// sagt «Ikke levert» om alle, og bedt om å avslutte uten kortene deres.
import type { GameBundle } from '../data/gameBundle';

export type FinishDoor =
  | { to: 'EndGame'; gameId: string }
  | { to: 'CupFinish'; cupId: string }
  | { to: 'web'; path: string };

/** Setningen og knappen til hver dør. */
export const FINISH_DOOR_TEXT = {
  EndGame: { body: 'Denne matchen avsluttes sammen med runden.', button: 'Avslutt runden' },
  CupFinish: { body: 'Denne matchen avslutter du sammen med cupen.', button: 'Gå til avslutningen av cupen' },
  web: { body: 'Denne matchen avslutter du på nettsiden.', button: 'Åpne matchen på nettsiden' },
} as const;

/** Døra til en match som leser en runde, eller `null` for et spill som avsluttes for seg selv. */
export function finishDoorOf({ game, sourceRound }: Pick<GameBundle, 'game' | 'sourceRound'>): FinishDoor | null {
  if (!game.sourceGameId) return null;
  if (sourceRound?.status === 'active') return { to: 'EndGame', gameId: game.sourceGameId };
  if (game.tournamentId) return { to: 'CupFinish', cupId: game.tournamentId };
  return { to: 'web', path: `/games/${encodeURIComponent(game.id)}` };
}
