// A round for four friends with new teams along the way (#3209): 18 holes in
// parts, and each part has its own game and its own teams. Every player
// collects points alone, also on the holes where they play as a team.
//
// This module owns the setup in `games.mode_config`: its shape, its limits, the
// defaults and the ready setups (AGENTS.md trap 4). The payload, the screens
// and the engine (`lib/scoring/modes/mixedRound.ts`) all read it from here. The
// setup holds seats only, never a user id, so it stands when a player is
// swapped before the start.
//
// Pure file, no server imports: the app bundles it through Metro.

import { FOUR_SEAT_PAIRINGS, SEATS_BY_PAIRING, type FourSeatPairing } from './fourSeats';

export const MIXED_ROUND_PLAYERS = 4;
export const MIXED_ROUND_HOLES = 18;

export const MIXED_ROUND_SCORINGS = ['net', 'gross'] as const;
export type MixedRoundScoring = (typeof MIXED_ROUND_SCORINGS)[number];

/** A withdrawn player: the others play on, or the holes left give no points. */
export const MIXED_ROUND_WITHDRAWALS = ['play_on', 'stop'] as const;
export type MixedRoundWithdrawal = (typeof MIXED_ROUND_WITHDRAWALS)[number];

/** When the points are given: on every hole, or one sum for the part. */
export const MIXED_ROUND_PER = ['hole', 'part'] as const;
export type MixedRoundPer = (typeof MIXED_ROUND_PER)[number];

export const MIXED_ROUND_POINTS = { min: 1, max: 5 } as const;
export const MIXED_ROUND_ALLOWANCE = { min: 0, max: 100 } as const;

// `type`, not `interface`: the config is written to a Json column.
export type MixedRoundAllowance = {
  /** Per cent of the difference to the lowest of the four, in best ball. */
  best_ball: number;
  /** Per cent of each player's own course handicap, in singles and all against all. */
  own: number;
};

type PartBase = {
  /** The first hole of the part, and the last (both included). */
  from: number;
  to: number;
  /** A part of one hole is always `hole`. */
  per: MixedRoundPer;
  points: number;
};

export type MixedRoundPart =
  /** Two against two. No tie rule: all four would get the same. */
  | (PartBase & { game: 'best_ball'; pairing: FourSeatPairing })
  /** Two matches: in `12-34`, 1 meets 2 and 3 meets 4. */
  | (PartBase & { game: 'singles'; pairing: FourSeatPairing; tie: 'none' | 'half' })
  /** `carry` only on every hole, in a part of two holes or more. */
  | (PartBase & { game: 'all'; tie: 'none' | 'half' | 'carry' });

export type MixedRoundGame = MixedRoundPart['game'];

/** `games.mode_config` for `mixed_round`. */
export type MixedRoundConfig = {
  kind: 'mixed_round';
  /** One player per seat: `team_number` is a seat, not a team. */
  team_size: 1;
  teams_count: 4;
  scoring: MixedRoundScoring;
  /** Always stored, only used with `net`. */
  allowance: MixedRoundAllowance;
  withdrawal: MixedRoundWithdrawal;
  /** In order, and every hole 1–18 is in exactly one part. */
  parts: MixedRoundPart[];
};

export const MIXED_ROUND_DEFAULTS = {
  scoring: 'net',
  allowance: { best_ball: 90, own: 100 },
  withdrawal: 'play_on',
} as const satisfies Pick<MixedRoundConfig, 'scoring' | 'allowance' | 'withdrawal'>;

/**
 * The keys the reader knows, at each level. A setup with any other key is from
 * after this build's time, so `readMixedRoundConfig` refuses it whole. A new key
 * goes in here in the same change that starts writing it, and it must not be
 * required of a setup stored before: an older round would then be refused.
 */
const CONFIG_KEYS: readonly string[] = [
  'kind',
  'team_size',
  'teams_count',
  'scoring',
  'allowance',
  'withdrawal',
  'parts',
] satisfies (keyof MixedRoundConfig)[];
const ALLOWANCE_KEYS: readonly string[] = [
  'best_ball',
  'own',
] satisfies (keyof MixedRoundAllowance)[];
const PART_KEYS: readonly string[] = ['from', 'to', 'game', 'per', 'points'] satisfies (
  | keyof PartBase
  | 'game'
)[];
/** What each game has in addition. A key that is there must have one of its values. */
const RULES_BY_GAME: Record<MixedRoundGame, Record<string, readonly string[]>> = {
  best_ball: { pairing: FOUR_SEAT_PAIRINGS },
  singles: { pairing: FOUR_SEAT_PAIRINGS, tie: ['none', 'half'] },
  all: { tie: ['none', 'half', 'carry'] },
};

/** The setup for a new round. What is not chosen gets the default. */
export function buildMixedRoundConfig(input: {
  parts: MixedRoundPart[];
  scoring?: MixedRoundScoring;
  allowance?: Partial<MixedRoundAllowance>;
  withdrawal?: MixedRoundWithdrawal;
}): MixedRoundConfig {
  const { allowance } = MIXED_ROUND_DEFAULTS;
  return {
    kind: 'mixed_round',
    team_size: 1,
    teams_count: MIXED_ROUND_PLAYERS,
    scoring: input.scoring ?? MIXED_ROUND_DEFAULTS.scoring,
    allowance: {
      best_ball: input.allowance?.best_ball ?? allowance.best_ball,
      own: input.allowance?.own ?? allowance.own,
    },
    withdrawal: input.withdrawal ?? MIXED_ROUND_DEFAULTS.withdrawal,
    parts: input.parts,
  };
}

const bestBall = (from: number, to: number, pairing: FourSeatPairing): MixedRoundPart => ({
  from,
  to,
  game: 'best_ball',
  pairing,
  per: 'hole',
  points: 1,
});
const singles = (from: number, to: number, pairing: FourSeatPairing): MixedRoundPart => ({
  from,
  to,
  game: 'singles',
  pairing,
  per: 'hole',
  tie: 'none',
  points: 1,
});
const all = (from: number, to: number): MixedRoundPart => ({
  from,
  to,
  game: 'all',
  per: 'hole',
  tie: 'none',
  points: 1,
});

/**
 * The setups that are filled in from the start. Every pair is a team on equally
 * many holes of best ball. 9 + 9 is not here: its parts are empty until the
 * organiser picks a game, so it lives on the screen only.
 */
export const MIXED_ROUND_READY_SETUPS = {
  six_six_six: buildMixedRoundConfig({
    parts: [bestBall(1, 6, '12-34'), bestBall(7, 12, '13-24'), bestBall(13, 18, '14-23')],
  }),
  three_by_six: buildMixedRoundConfig({
    parts: [
      bestBall(1, 3, '12-34'),
      all(4, 6),
      bestBall(7, 9, '13-24'),
      singles(10, 12, '14-23'),
      bestBall(13, 15, '14-23'),
      all(16, 18),
    ],
  }),
};

/** The players on one side of a match, as seats. */
export type SeatSide = number[];

/** The matches of a part, each a list of sides. Everything that shows or scores who meets whom asks here. */
export function matchupsForPart(part: MixedRoundPart): SeatSide[][] {
  switch (part.game) {
    case 'best_ball':
      return [SEATS_BY_PAIRING[part.pairing]];
    case 'singles':
      return SEATS_BY_PAIRING[part.pairing].map((pair) => pair.map((seat) => [seat]));
    case 'all':
      return [[[1], [2], [3], [4]]];
  }
}

/**
 * A round of Byttelag with a setup this build cannot read. The screens say so,
 * and take no strokes: only the setup knows whether a player has their own ball.
 */
export function isUnknownMixedRoundSetup(gameMode: string, modeConfig: unknown): boolean {
  return gameMode === 'mixed_round' && readMixedRoundConfig(modeConfig) === null;
}

/**
 * The setup from raw JSON, or `null` when it is not one the engine can play.
 *
 * A key or a value it does not know is refused, at every level, so an older app
 * build says that it does not know the setup instead of scoring it wrong. The
 * object comes back as it was given.
 */
export function readMixedRoundConfig(raw: unknown): MixedRoundConfig | null {
  if (!isRecord(raw) || !hasOnlyKeys(raw, CONFIG_KEYS)) return null;
  if (
    raw.kind !== 'mixed_round' ||
    raw.team_size !== 1 ||
    raw.teams_count !== MIXED_ROUND_PLAYERS ||
    !isOneOf(raw.scoring, MIXED_ROUND_SCORINGS) ||
    !isOneOf(raw.withdrawal, MIXED_ROUND_WITHDRAWALS)
  ) {
    return null;
  }
  const { allowance, parts } = raw;
  if (!isRecord(allowance) || !hasOnlyKeys(allowance, ALLOWANCE_KEYS)) return null;
  if (!ALLOWANCE_KEYS.every((key) => isWithin(allowance[key], MIXED_ROUND_ALLOWANCE))) return null;

  if (!Array.isArray(parts)) return null;
  let nextHole = 1;
  for (const part of parts as unknown[]) {
    if (!isRecord(part) || part.from !== nextHole || !isPart(part)) return null;
    nextHole = part.to + 1;
  }
  return nextHole === MIXED_ROUND_HOLES + 1 ? (raw as MixedRoundConfig) : null;
}

/** One part alone: its last hole, its game, the choices that game has, and its points. */
function isPart(part: Record<string, unknown>): part is MixedRoundPart {
  const { from, to, game, per, points, tie } = part;
  if (!isWithin(to, { min: Number(from), max: MIXED_ROUND_HOLES })) return false;
  if (!isOneOf(per, MIXED_ROUND_PER) || !isWithin(points, MIXED_ROUND_POINTS)) return false;
  if (!isOneOf(game, Object.keys(RULES_BY_GAME) as MixedRoundGame[])) return false;

  const rules = RULES_BY_GAME[game];
  if (!hasOnlyKeys(part, [...PART_KEYS, ...Object.keys(rules)])) return false;
  if (!Object.entries(rules).every(([key, values]) => isOneOf(part[key], values))) return false;

  const oneHole = from === to;
  if (oneHole && per !== 'hole') return false;
  return tie !== 'carry' || (per === 'hole' && !oneHole);
}

function isOneOf<T extends string>(value: unknown, known: readonly T[]): value is T {
  return (known as readonly unknown[]).includes(value);
}

function isWithin(value: unknown, { min, max }: { min: number; max: number }): value is number {
  return Number.isInteger(value) && Number(value) >= min && Number(value) <= max;
}

function hasOnlyKeys(value: Record<string, unknown>, known: readonly string[]): boolean {
  return Object.keys(value).every((key) => known.includes(key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
