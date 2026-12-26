// native/app/src/lib/mateHole.ts
// Den som er trukket, kan fortsatt føre for resten av gruppa. Regelen for hvem og
// hvilket hull er den delte (`lib/games/mateScoringHole.ts`); her er bare bundelen
// og slagene på telefonen.
import { mateScoringHole, openMates } from '../../../../lib/games/mateScoringHole';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { toRoster } from './roster';
import { gameHoleNumbers } from './segmentRound';
import { cardModeFor } from './teamPlay';

/** Hullet «Før for de andre» åpner, eller `null` når ingen har et åpent kort. */
export function mateHoleFor(
  { game, players }: Pick<GameBundle, 'game' | 'players'>,
  scores: readonly LocalScore[],
  userId: string,
): number | null {
  const roster = toRoster(players).map((entry) => ({ ...entry, team_number: entry.player.teamNumber }));
  const me = roster.find((entry) => entry.user_id === userId);
  if (!me?.withdrawn_at || game.status !== 'active') return null;
  const mates = openMates(game.gameMode as GameMode, roster, me);
  if (mates.length === 0) return null;
  return mateScoringHole({
    mates,
    players: roster,
    cardMode: cardModeFor(game),
    rows: scores.filter((score) => score.strokes != null),
    holes: gameHoleNumbers(game),
    startType: game.startType,
  });
}
