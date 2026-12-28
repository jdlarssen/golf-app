// #3199: sluttspillet «Helgecupen» for åtte, som serveren sender det. Lavest
// tall slår på hvert hull. Anna og Eva vinner runde 1, Bo og Finn blir nummer to.
import { buildKnockoutBallConfig, type MiniCupAward } from '../../../../lib/games/miniCup';
import { stampNewGameModeConfig } from '../../../../lib/games/modeConfigEdit';
import type { GameStatus } from '../../../../lib/games/status';
import { buildKnockoutView, type BallInput, type KnockoutView } from '../../../../lib/knockout/view';
import type { BallSeats } from '../../../../lib/knockout/bracket';
import type { KnockoutRound, KnockoutRound2For, KnockoutSize } from '../../../../lib/knockout/setup';
import { computeMiniCup } from '../../../../lib/scoring/modes/miniCup';

const NAMES: Record<string, string> = {
  anna: 'Anna Lie', dina: 'Dina Moe', bo: 'Bo Vik', cato: 'Cato Ås',
  eva: 'Eva Dahl', hanne: 'Hanne Li', finn: 'Finn Bø', geir: 'Geir Nes',
};
export const BALL_A: BallSeats = ['anna', 'dina', 'bo', 'cato'];
export const BALL_B: BallSeats = ['eva', 'hanne', 'finn', 'geir'];
const STROKES: Record<string, number> = { anna: 3, bo: 4, cato: 5, dina: 6, eva: 3, finn: 4, geir: 5, hanne: 6 };

export type FixtureBall = {
  round: KnockoutRound;
  ball: number;
  players: BallSeats;
  status?: GameStatus;
  /** Hullene spilleren har slag på, fra 1. Uten: alle 18 når ballen er ferdig, ellers ingen. */
  holes?: number | Partial<Record<string, number>>;
  awarded?: MiniCupAward[];
  locked?: BallSeats;
};

export function knockoutFixture({
  size = 8,
  round2For = 'all',
  balls,
  ...over
}: { size?: KnockoutSize; round2For?: KnockoutRound2For; balls: FixtureBall[] } & Partial<
  Pick<KnockoutView, 'name' | 'organiserGone'>
>): KnockoutView {
  const input = balls.map(({ round, ball, players, status = 'finished', holes, awarded, locked }): BallInput => {
    const through = (id: string) =>
      (typeof holes === 'object' ? holes[id] : holes) ?? (status === 'finished' ? 18 : 0);
    const config = stampNewGameModeConfig(
      buildKnockoutBallConfig({ bracket: { size, round, ball }, tie: 'last_hole_won' }),
    );
    return {
      round,
      ball,
      gameId: `r${round}-${ball}`,
      status,
      teeOffAt: `2027-10-${round === 1 ? '09' : '10'}T07:${ball}0:00Z`,
      startedAt: null,
      timeZone: 'Europe/Oslo',
      lockedOrder: locked ?? null,
      result: computeMiniCup(awarded ? { ...config, awarded } : config, {
        players: players.map((userId, i) => ({ userId, teamNumber: i + 1, flightNumber: 1, courseHandicap: 0 })),
        holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
        scores: players.flatMap((userId) =>
          Array.from({ length: through(userId) }, (_, i) => ({ userId, holeNumber: i + 1, gross: STROKES[userId] })),
        ),
      }),
    };
  });
  return buildKnockoutView({
    id: 'k1',
    name: 'Helgecupen',
    createdBy: 'anna',
    organiserGone: false,
    size,
    round2For,
    balls: input,
    players: Object.fromEntries(Object.entries(NAMES).map(([id, name]) => [id, { name }])),
    ...over,
  });
}

export const ROUND_1: FixtureBall[] = [
  { round: 1, ball: 1, players: BALL_A },
  { round: 1, ball: 2, players: BALL_B },
];
/** Runde 2 er satt opp, og låst fra rekkefølgen i runde 1. */
export const ROUND_2: FixtureBall[] = [
  { ...ROUND_1[0], locked: ['anna', 'bo', 'cato', 'dina'] },
  { ...ROUND_1[1], locked: ['eva', 'finn', 'geir', 'hanne'] },
  { round: 2, ball: 1, players: ['anna', 'eva', 'bo', 'finn'], status: 'scheduled' },
  { round: 2, ball: 2, players: ['cato', 'geir', 'dina', 'hanne'], status: 'scheduled' },
];
