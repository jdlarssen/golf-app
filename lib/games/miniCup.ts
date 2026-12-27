// Minicup (#3199): four players, 18 holes, one card. Holes 1–9 are two
// semifinals in singles match play; on holes 10–18 the winners play the final
// and the two others the bronze final.
//
// This module owns the setup in `games.mode_config`: its shape, its limits, the
// default and the three ways to draw the semifinals (AGENTS.md trap 4). The
// validator, the engine and the app all read it from here. Who plays the
// finals is never stored: the engine finds it from the card
// (`lib/scoring/modes/miniCup.ts`).
//
// Pure file, no server imports: the app bundles it through Metro.
import {
  BALL_PLAYERS,
  KNOCKOUT_ROUNDS,
  KNOCKOUT_SIZES,
  knockoutBallCount,
  type KnockoutBracket,
} from '@/lib/knockout/setup';

/**
 * The player on one side of a match: a seat (`game_players.team_number`, 1–4),
 * or the winner or loser of an earlier match.
 */
export type MatchSideRef<Id extends string = string> =
  | { seat: number }
  | { winner_of: Id }
  | { loser_of: Id };

export type MiniCupMatchId = 'sf1' | 'sf2' | 'final' | 'bronze';

/** What decides a match that is all square after its last hole: the organiser's choice. */
export const MINI_CUP_TIE_RULES = ['last_hole_won', 'fewest_strokes'] as const;
export type MiniCupTieRule = (typeof MINI_CUP_TIE_RULES)[number];
export const MINI_CUP_DEFAULT_TIE: MiniCupTieRule = 'last_hole_won';

export const MINI_CUP_PLAYERS = BALL_PLAYERS;

// `type`, not `interface`: the config is written to a Json column.
export type MiniCupMatch = {
  id: MiniCupMatchId;
  /** The first hole of the match, and the last (both included). */
  from: number;
  to: number;
  sides: [MatchSideRef<MiniCupMatchId>, MatchSideRef<MiniCupMatchId>];
};

/** The organiser decided the match: the player on this seat goes through. */
export type MiniCupAward = { match: MiniCupMatchId; seat: number };

/** `games.mode_config` for `mini_cup`. */
export type MiniCupConfig = {
  kind: 'mini_cup';
  /** One player per side: `team_number` is a seat, not a team. */
  team_size: 1;
  teams_count: 4;
  tie: MiniCupTieRule;
  /** Earlier matches first: a side can only point back. */
  matches: MiniCupMatch[];
  /** The strokes are always the difference in the match, never the full handicap. */
  match_strokes: 'difference';
  /** Stamped on new games as on singles match play (`stampNewMatchConfig`). */
  par_strokes?: 'difference';
  /** Only on a ball in a knockout for eight or sixteen: which ball it is. */
  bracket?: KnockoutBracket;
  /** Only together with `bracket`, one per match at most. Written by `award_knockout_match` (0289). */
  awarded?: MiniCupAward[];
};

/**
 * The keys the reader knows, at each level. A setup with any other key is from
 * after this build's time, so `readMiniCupConfig` refuses it whole. A new key or
 * stamp goes in here in the same change that starts writing it.
 */
const CONFIG_KEYS: readonly string[] = [
  'kind',
  'team_size',
  'teams_count',
  'tie',
  'matches',
  'match_strokes',
  'par_strokes',
  'bracket',
  'awarded',
] satisfies (keyof MiniCupConfig)[];
const MATCH_KEYS: readonly string[] = ['id', 'from', 'to', 'sides'] satisfies (keyof MiniCupMatch)[];
const BRACKET_KEYS: readonly string[] = ['size', 'round', 'ball'] satisfies (keyof KnockoutBracket)[];
const AWARD_KEYS: readonly string[] = ['match', 'seat'] satisfies (keyof MiniCupAward)[];
/** The keys each kind of side has. */
const SIDE_KEYS = { seat: ['seat'], winner_of: ['winner_of'], loser_of: ['loser_of'] } as const;

/** The three ways four seats can meet in two semifinals. The first is the default. */
export const MINI_CUP_PAIRINGS = ['12-34', '13-24', '14-23'] as const;
export type MiniCupPairing = (typeof MINI_CUP_PAIRINGS)[number];

const SEATS_BY_PAIRING: Record<MiniCupPairing, [[number, number], [number, number]]> = {
  '12-34': [[1, 2], [3, 4]],
  '13-24': [[1, 3], [2, 4]],
  '14-23': [[1, 4], [2, 3]],
};

const SEMIFINAL_HOLES = { from: 1, to: 9 } as const;
const FINAL_HOLES = { from: 10, to: 18 } as const;
const WHOLE_ROUND = { from: 1, to: 18 } as const;

/** The setup for a new minicup. Without a choice: 1 against 2, 3 against 4, last hole won. */
export function buildMiniCupConfig(
  choice: { pairing?: MiniCupPairing; tie?: MiniCupTieRule } = {},
): MiniCupConfig {
  const [first, second] = SEATS_BY_PAIRING[choice.pairing ?? MINI_CUP_PAIRINGS[0]];
  return {
    kind: 'mini_cup',
    team_size: 1,
    teams_count: MINI_CUP_PLAYERS,
    tie: choice.tie ?? MINI_CUP_DEFAULT_TIE,
    match_strokes: 'difference',
    matches: [
      { id: 'sf1', ...SEMIFINAL_HOLES, sides: [{ seat: first[0] }, { seat: first[1] }] },
      { id: 'sf2', ...SEMIFINAL_HOLES, sides: [{ seat: second[0] }, { seat: second[1] }] },
      { id: 'final', ...FINAL_HOLES, sides: [{ winner_of: 'sf1' }, { winner_of: 'sf2' }] },
      { id: 'bronze', ...FINAL_HOLES, sides: [{ loser_of: 'sf1' }, { loser_of: 'sf2' }] },
    ],
  };
}

/**
 * The setup for one ball in a knockout for eight or sixteen. Seat 1 meets seat 2
 * and seat 3 meets seat 4: `lib/knockout/bracket.ts` puts the players on the seats.
 */
export function buildKnockoutBallConfig({
  bracket,
  tie,
}: {
  bracket: KnockoutBracket;
  tie?: MiniCupTieRule;
}): MiniCupConfig {
  const config = buildMiniCupConfig({ tie });
  return { ...config, matches: isTwoMatchBall(bracket) ? twoMatches() : config.matches, bracket };
}

/** Eight players in round 2: they met each other in round 1, so each plays one match over 18 holes. */
function isTwoMatchBall({ size, round }: KnockoutBracket): boolean {
  return size === 8 && round === 2;
}

function twoMatches(): MiniCupMatch[] {
  return [
    { id: 'final', ...WHOLE_ROUND, sides: [{ seat: 1 }, { seat: 2 }] },
    { id: 'bronze', ...WHOLE_ROUND, sides: [{ seat: 3 }, { seat: 4 }] },
  ];
}

/** Which of the three draws a valid setup is: who seat 1 meets. */
export function miniCupPairingOf(config: MiniCupConfig): MiniCupPairing {
  const semifinal = config.matches.find((m) => seatsOf(m).includes(1));
  const opponent = semifinal && seatsOf(semifinal).find((seat) => seat !== 1);
  return opponent === 3 ? '13-24' : opponent === 4 ? '14-23' : '12-34';
}

/**
 * Seats the players for a minicup. A player who has a seat keeps it; the others
 * get the free ones in the order of the list, so a list nobody has touched is
 * seats 1–4 from the top. A player past the fourth gets none.
 *
 * All four are one group on the course, so the flight is always 1. The two
 * columns are set together or not at all (`game_players_team_flight_consistency`).
 */
export function seatMiniCupPlayers<T extends { team_number: number | null }>(
  players: readonly T[],
): (T & { team_number: number | null; flight_number: number | null })[] {
  const taken = new Set<number>();
  const kept = players.map(({ team_number: seat }) => {
    if (seat === null || !isMiniCupSeat(seat) || taken.has(seat)) return null;
    taken.add(seat);
    return seat;
  });
  const free = [1, 2, 3, 4].filter((seat) => !taken.has(seat));
  return players.map((player, i) => {
    const seat = kept[i] ?? free.shift() ?? null;
    return { ...player, team_number: seat, flight_number: seat === null ? null : 1 };
  });
}

export function isMiniCupSeat(seat: number): boolean {
  return Number.isInteger(seat) && seat >= 1 && seat <= MINI_CUP_PLAYERS;
}

/**
 * Whether a stored setup is a ball in a knockout for eight or sixteen. Asks only
 * for the key, so a bracket from after this build's time is one too.
 */
export function isKnockoutBall(modeConfig: unknown): boolean {
  return isRecord(modeConfig) && modeConfig.bracket !== undefined;
}

/** Which ball in a knockout for eight or sixteen a stored setup is. `null` for everything else, and for a setup this build does not know. */
export function knockoutBallOf(modeConfig: unknown): KnockoutBracket | null {
  return readMiniCupConfig(modeConfig)?.bracket ?? null;
}

/** Whether a reader who meets an unknown setup can enter strokes: a player in the round, not yet done with it. */
export function canEnterStrokes(
  status: string,
  me: { submitted_at?: string | null; withdrawn_at?: string | null } | null | undefined,
): boolean {
  return status === 'active' && me != null && me.submitted_at == null && me.withdrawn_at == null;
}

/**
 * A minicup with a setup this build cannot read. Home, the hole page and the
 * board say so; strokes are entered as before, since each player has a ball.
 */
export function isUnknownMiniCupSetup(gameMode: string, modeConfig: unknown): boolean {
  return gameMode === 'mini_cup' && readMiniCupConfig(modeConfig) === null;
}

/**
 * The setup from raw JSON, or `null` when it is not one the engine can play.
 *
 * It takes two shapes. The four matches above, on holes 1–9 and 10–18, where
 * the semifinals seat 1–4 once each: which seats meet, and on which side, is
 * free. And, for eight players in round 2 only, the two matches over 18 holes
 * with the seats as they are built. A key, a rule or a stamp it does not know is
 * refused too, so an older app build says that it does not know the setup
 * instead of showing a wrong result. So is a setup without `match_strokes`,
 * which the singles engine would score on the full handicap. The object comes
 * back as it was given, with the stamps a new game carries.
 */
export function readMiniCupConfig(raw: unknown): MiniCupConfig | null {
  if (!isRecord(raw) || !hasOnlyKeys(raw, CONFIG_KEYS)) return null;
  if (raw.kind !== 'mini_cup' || raw.team_size !== 1 || raw.teams_count !== MINI_CUP_PLAYERS) {
    return null;
  }
  if (!(MINI_CUP_TIE_RULES as readonly unknown[]).includes(raw.tie)) return null;
  if (raw.match_strokes !== 'difference') return null;
  if (raw.par_strokes !== undefined && raw.par_strokes !== 'difference') return null;

  const bracket = raw.bracket === undefined ? undefined : readBracket(raw.bracket);
  if (bracket === null) return null;

  const isTwoMatches = bracket !== undefined && isTwoMatchBall(bracket);
  const shape = isTwoMatches ? twoMatches() : buildMiniCupConfig().matches;
  const seats = seatsInShape(raw.matches, shape);
  if (seats === null) return null;
  const seatsFit = isTwoMatches
    ? seats.every((seat, i) => seat === i + 1)
    : [1, 2, 3, 4].every((seat) => seats.includes(seat));
  if (!seatsFit) return null;
  if (raw.awarded !== undefined && (!bracket || !areAwards(raw.awarded, shape))) return null;
  return raw as MiniCupConfig;
}

/** The seats in the order the matches name them, or `null` when the matches are not those in `shape`. */
function seatsInShape(matches: unknown, shape: readonly MiniCupMatch[]): unknown[] | null {
  if (!Array.isArray(matches) || matches.length !== shape.length) return null;
  const seats: unknown[] = [];
  for (const [i, expected] of shape.entries()) {
    const match: unknown = matches[i];
    if (!isRecord(match) || !hasOnlyKeys(match, MATCH_KEYS)) return null;
    if (!Array.isArray(match.sides) || match.sides.length !== 2) return null;
    if (match.id !== expected.id || match.from !== expected.from || match.to !== expected.to) {
      return null;
    }
    for (const [s, expectedSide] of expected.sides.entries()) {
      const side: unknown = match.sides[s];
      if (!isRecord(side) || !hasSourceOf(side, expectedSide)) return null;
      if ('seat' in expectedSide) seats.push(side.seat);
    }
  }
  return seats;
}

/** The bracket, or `null` when there is no such ball. */
function readBracket(raw: unknown): KnockoutBracket | null {
  if (!isRecord(raw) || !hasOnlyKeys(raw, BRACKET_KEYS)) return null;
  const size = KNOCKOUT_SIZES.find((s) => s === raw.size);
  const round = KNOCKOUT_ROUNDS.find((r) => r === raw.round);
  const { ball } = raw;
  if (size === undefined || round === undefined) return null;
  if (typeof ball !== 'number' || !Number.isInteger(ball)) return null;
  return ball >= 1 && ball <= knockoutBallCount(size, round, 'all') ? { size, round, ball } : null;
}

/** A list with one entry at most for each match in the ball. */
function areAwards(raw: unknown, matches: readonly MiniCupMatch[]): boolean {
  if (!Array.isArray(raw)) return false;
  const decided = new Set<unknown>();
  return raw.every((award: unknown) => {
    if (!isRecord(award) || !hasOnlyKeys(award, AWARD_KEYS) || decided.has(award.match)) return false;
    decided.add(award.match);
    const isSeat = typeof award.seat === 'number' && isMiniCupSeat(award.seat);
    return isSeat && matches.some((match) => match.id === award.match);
  });
}

function seatsOf(match: MiniCupMatch): number[] {
  return match.sides.flatMap((side) => ('seat' in side ? [side.seat] : []));
}

/** The same kind of source as `expected` and nothing else. A match it points back to is the same one; a seat is free. */
function hasSourceOf(side: Record<string, unknown>, expected: MatchSideRef): boolean {
  if ('seat' in expected) return hasOnlyKeys(side, SIDE_KEYS.seat);
  if ('winner_of' in expected) {
    return hasOnlyKeys(side, SIDE_KEYS.winner_of) && side.winner_of === expected.winner_of;
  }
  return hasOnlyKeys(side, SIDE_KEYS.loser_of) && side.loser_of === expected.loser_of;
}

function hasOnlyKeys(value: Record<string, unknown>, known: readonly string[]): boolean {
  return Object.keys(value).every((key) => known.includes(key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
