// #3209: det dialogene sier når noen trekker seg fra Byttelag, og når trekket
// angres. Poengene som er vunnet, står, så de andre formatenes «teller ikke med i
// resultatene» er feil her. Dialogen nevner også hullene spilleren mangler score
// på: appen vet ikke hvilket hull trekket kom på.
import { holesMissingFor, missingScoresText } from '../../../../lib/leaderboard/mixedRoundText';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { shortNameLookup } from './leaderboardModel';
import { MIXED_ROUND_TEXT, mixedRoundT } from './mixedRoundCopy';

export interface MixedRoundWithdrawText {
  /** «Trekk meg». */
  self: (userId: string) => string;
  /** Arrangøren trekker en annen. */
  organiser: (userId: string) => string;
  /** Avslutningen, om alle som er huket av. */
  ending: string;
  /** «Even mangler score på hull 7–8. …», eller `null` når ingen mangler. */
  missing: (userId: string) => string | null;
  /** Angre: `null` er deg selv. */
  undo: (userId: string | null) => string;
}

/** `null` i alle andre formater: de beholder sine egne tekster. */
export function mixedRoundWithdrawText(
  { game, players }: Pick<GameBundle, 'game' | 'players'>,
  scores: readonly LocalScore[],
): MixedRoundWithdrawText | null {
  if (game.gameMode !== 'mixed_round') return null;
  const nameOf = shortNameLookup(players);
  const rows = scores.map(({ userId, holeNumber, strokes }) => ({ userId, holeNumber, gross: strokes }));
  const missing = (userId: string, name: string | null) =>
    missingScoresText(holesMissingFor(rows, userId), name, mixedRoundT);
  const withMissing = (text: string, holes: string | null) => (holes ? `${text}\n\n${holes}` : text);
  return {
    self: (userId) => withMissing(MIXED_ROUND_TEXT.withdraw.self, missing(userId, null)),
    organiser: (userId) =>
      withMissing(mixedRoundT('withdraw.organiser', { name: nameOf(userId) }), missing(userId, nameOf(userId))),
    ending: MIXED_ROUND_TEXT.withdraw.ending,
    missing: (userId) => missing(userId, nameOf(userId)),
    undo: (userId) =>
      mixedRoundT('withdraw.undo', {
        who: userId === null ? 'you' : 'other',
        name: userId === null ? '' : nameOf(userId),
      }),
  };
}
