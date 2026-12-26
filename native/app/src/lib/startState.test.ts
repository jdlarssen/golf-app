// #3174: hva et planlagt spill venter på (Type A).
import { startStateOf } from './startState';

const OUT = '2026-12-20T10:00:00.000Z';
type Input = Parameters<typeof startStateOf>[0];

/** Nina har trukket seg fra en fourball, og ingen har valgt om Jon spiller alene. */
const fourball = (roundStatus: string) =>
  ({
    game: {
      status: 'scheduled',
      cupStatus: 'active',
      tournamentId: 'cup',
      gameMode: 'fourball_matchplay',
      modeConfig: { team_size: 2 },
      scheduledTeeOffAt: null,
    },
    players: [
      ['per', 1, null],
      ['ola', 1, null],
      ['nina', 2, OUT],
      ['jon', 2, null],
    ].map(([userId, teamNumber, withdrawnAt]) => ({ userId, teamNumber, withdrawnAt })),
    sourceRound: { status: roundStatus, gameMode: 'solo_strokeplay', modeConfig: {}, isRoundCard: true, scheduledTeeOffAt: null, roster: [] },
  }) as unknown as Input;

it.each([
  ['active', 'play_on_pending'],
  ['finished', 'decided_by_withdrawal'],
])('runden fourballen leser er %s: %s', (roundStatus, expected) => {
  expect(startStateOf(fourball(roundStatus))).toBe(expected);
});
