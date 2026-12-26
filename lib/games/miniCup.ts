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

export const MINI_CUP_PLAYERS = 4;

// `type`, not `interface`: the config is written to a Json column.
export type MiniCupMatch = {
  id: MiniCupMatchId;
  /** The first hole of the match, and the last (both included). */
  from: number;
  to: number;
  sides: [MatchSideRef<MiniCupMatchId>, MatchSideRef<MiniCupMatchId>];
};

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
] satisfies (keyof MiniCupConfig)[];
const MATCH_KEYS: readonly string[] = ['id', 'from', 'to', 'sides'] satisfies (keyof MiniCupMatch)[];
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
 * The first version takes one shape only: the four matches above, on holes
 * 1–9 and 10–18, where the semifinals seat 1–4 once each. Which seats meet,
 * and on which side, is free. A key, a rule or a stamp it does not know is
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

  const matches = raw.matches;
  const shape = buildMiniCupConfig().matches;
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
  const everySeatOnce = [1, 2, 3, 4].every((seat) => seats.includes(seat));
  return everySeatOnce ? (raw as MiniCupConfig) : null;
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
