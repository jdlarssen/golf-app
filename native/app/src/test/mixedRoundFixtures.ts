// #3209: Byttelag med de fire fra minicupen. Alle får fire slag på hvert hull, og
// ett til for hver gang hullet står i `lost`.
import { MIXED_ROUND_READY_SETUPS, type MixedRoundConfig } from '../../../../lib/games/mixedRound';
import type { BundleGame } from '../data/gameBundle';
import { cupBundle } from './miniCupFixtures';

/** 3 + 3 + 3 + 3 + 3 + 3: hull 1–3 best ball, hull 4–6 alle mot alle, hull 10–12 singler. */
export const THREE_BY_SIX: MixedRoundConfig = MIXED_ROUND_READY_SETUPS.three_by_six;

/** Et oppsett fra en senere versjon: en del med én ball per lag. */
export const UNKNOWN_MIXED_SETUP = {
  ...THREE_BY_SIX,
  parts: THREE_BY_SIX.parts.map((part, i) => (i === 0 ? { ...part, game: 'foursomes' } : part)),
};

export const mixedBundle = (opts: NonNullable<Parameters<typeof cupBundle>[0]> = {}) =>
  cupBundle({ ...opts, game: { gameMode: 'mixed_round', modeConfig: THREE_BY_SIX, ...opts.game } });
