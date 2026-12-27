// #3199: runden fra tegningene. Selma møter Aksel og Tuva møter Even i
// semifinalene. Alle får par, og ett slag til for hver gang hullet står i `lost`.
import { buildKnockoutBallConfig, buildMiniCupConfig } from '../../../../lib/games/miniCup';
import { stampNewGameModeConfig } from '../../../../lib/games/modeConfigEdit';
import type { KnockoutBracket } from '../../../../lib/knockout/setup';
import type { LocalScore } from '../data/db';
import type { BundleGame } from '../data/gameBundle';
import { homeBundle, homePlayer, holeScores } from './homeFixtures';

export const CUP_IDS = ['selma', 'aksel', 'tuva', 'even'] as const;
export type CupId = (typeof CUP_IDS)[number];
const NAMES: Record<CupId, string> = {
  selma: 'Selma Lie',
  aksel: 'Aksel Berg',
  tuva: 'Tuva Moe',
  even: 'Even Aas',
};

/** Selma slår Aksel 2&1 på hull 8. Tuva og Even ender likt; Tuva vinner hull 8 sist. */
export const SEMIFINALS: Partial<Record<CupId, number[]>> = { aksel: [3, 6], tuva: [2], even: [8] };

/** Et oppsett fra en senere versjon: en nøkkel leseren ikke kjenner. */
export const UNKNOWN_SETUP = { ...buildMiniCupConfig(), rounds: 2 };

/** Oppsettet til én ball i et sluttspill for åtte eller seksten. */
export const ballSetup = (size: KnockoutBracket['size'], round: KnockoutBracket['round'], ball: number) =>
  stampNewGameModeConfig(buildKnockoutBallConfig({ bracket: { size, round, ball } }));

export function cupBundle(
  opts: { game?: Partial<BundleGame>; handicaps?: Partial<Record<CupId, number>> } = {},
) {
  return {
    ...homeBundle({
      game: {
        name: 'Lørdagsrunden',
        gameMode: 'mini_cup',
        modeConfig: stampNewGameModeConfig(buildMiniCupConfig()),
        ...opts.game,
      },
      players: CUP_IDS.map((userId, i) =>
        homePlayer({
          userId,
          name: NAMES[userId],
          teamNumber: i + 1,
          courseHandicap: opts.handicaps?.[userId] ?? 10,
        }),
      ),
    }),
    courseName: 'Bjørkli',
  };
}

export function cupScores(opts: {
  through: number;
  lost?: Partial<Record<CupId, number[]>>;
  /** Bare disse har ført hullet etter `through`. */
  next?: CupId[];
}): LocalScore[] {
  const lost = opts.lost ?? SEMIFINALS;
  return CUP_IDS.flatMap((userId) =>
    holeScores('g-live', userId, opts.through + (opts.next?.includes(userId) ? 1 : 0), 4).map((row) => ({
      ...row,
      strokes: 4 + (lost[userId] ?? []).filter((hole) => hole === row.holeNumber).length,
    })),
  );
}
