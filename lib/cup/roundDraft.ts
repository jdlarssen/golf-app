import type { HoleRange } from '@/lib/scoring/holeSegment';
import type { TeamBallFormat, TeamBallStretch } from '@/lib/scoring/modes/types';
import { ALLOWANCE_DEFAULTS } from './allowance';
import type { PairingStrategy } from './cupPairing';
import { suggestMatchPoints, type RoundGroup, type RoundMatch, type RoundMatchType, type RoundSetup } from './roundBuild';

/**
 * A cup round while the organiser sets it up in the app (#3174).
 *
 * The organiser thinks in games: «singles, a new match every ninth hole». The
 * server thinks in matches with two sides each (`RoundSetup`). This turns one
 * into the other, both ways, so a saved round opens again as what it was made
 * from. The games are the same in every group. A group is two players from each
 * team, so its team matches are given, and its singles have only two set-ups.
 *
 * Pure: no reads, no writes. What a round may hold is `roundBuild`'s to say.
 */

/** Each player their own ball, or one ball per team (`foursomes`, `greensome`). */
export type DraftKind = 'singles' | 'bestBall' | TeamBallKind;
export type TeamBallKind = 'foursomes' | 'greensome';

export const isTeamBallKind = (kind: DraftKind): kind is TeamBallKind =>
  kind === 'foursomes' || kind === 'greensome';
/** What decides a best ball match: the most holes won, or the fewest strokes. */
export type BestBallScoring = 'holes' | 'strokes';

/** One stretch where a new match starts. Points are for each match on it. */
export type DraftPart = { holes: HoleRange; winPoints: number; tiePoints: number };

export type DraftGame = {
  id: string;
  kind: DraftKind;
  /** Best ball only. */
  scoring: BestBallScoring;
  allowancePct: number;
  /** Singles only: new opponents on every part, or the same ones all the way. */
  opponents: 'new' | 'same';
  parts: DraftPart[];
};

export type DraftGroup = {
  team1: readonly [string, string];
  team2: readonly [string, string];
  /** The parts (`partKey`) where the organiser swapped the app's opponents. */
  swapped: readonly string[];
};

/** A match of a saved round. `null` points = the cup's. */
export type SavedRoundMatch = Omit<RoundMatch, 'id'> & { side1: string[]; side2: string[] };

/** The round the cup already has, read by `loadSavedRound`. */
export type SavedRound = {
  /** The groups' scorecards. The next save replaces exactly these. */
  cardIds: string[];
  /** A group has started: the round can no longer be changed. */
  started: boolean;
  groups: { team1: string[]; team2: string[]; matches: SavedRoundMatch[] }[];
};

/** A new match every n holes. 18 is the whole round. */
export const ROUND_INTERVALS = [18, 9, 6, 3] as const;
export type RoundInterval = (typeof ROUND_INTERVALS)[number];

export const PLAYERS_PER_TEAM_IN_GROUP = 2;

export function everyNthHole(n: RoundInterval): HoleRange[] {
  return Array.from({ length: 18 / n }, (_, i) => ({ from: i * n + 1, to: (i + 1) * n }));
}

const sameHoles = (a: HoleRange, b: HoleRange) => a.from === b.from && a.to === b.to;
export const holesOverlap = (a: HoleRange, b: HoleRange) => a.from <= b.to && b.from <= a.to;

/** The game with a match on these holes too, or `null` when it already has one there. */
export function withPart(game: DraftGame, holes: HoleRange): DraftGame | null {
  if (game.parts.some((part) => holesOverlap(part.holes, holes))) return null;
  return { ...game, parts: [...game.parts, newPart(holes)].sort((a, b) => a.holes.from - b.holes.from) };
}

/** A tie gives half the win until the organiser picks something else. */
export function withWinPoints(part: DraftPart, winPoints: number): DraftPart {
  const untouched = part.tiePoints === part.winPoints / 2;
  return { ...part, winPoints, tiePoints: untouched ? winPoints / 2 : Math.min(part.tiePoints, winPoints) };
}

/** The points when every part gives the same, else `null`. */
export function samePoints(parts: readonly DraftPart[]): { winPoints: number; tiePoints: number } | null {
  const [first] = parts;
  if (!first) return null;
  const { winPoints, tiePoints } = first;
  return parts.every((p) => p.winPoints === winPoints && p.tiePoints === tiePoints) ? { winPoints, tiePoints } : null;
}

/** The interval the parts follow, or `null` when the organiser chose the holes. */
export function intervalOf(parts: readonly Pick<DraftPart, 'holes'>[]): RoundInterval | null {
  return (
    ROUND_INTERVALS.find((n) => {
      const holes = everyNthHole(n);
      return holes.length === parts.length && holes.every((range, i) => sameHoles(range, parts[i].holes));
    }) ?? null
  );
}

export const newPart = (holes: HoleRange): DraftPart => ({ holes, ...suggestMatchPoints(holes) });

export function defaultAllowance(kind: DraftKind, scoring: BestBallScoring): number {
  if (kind !== 'bestBall') return ALLOWANCE_DEFAULTS[kind];
  return scoring === 'holes' ? ALLOWANCE_DEFAULTS.fourball : ALLOWANCE_DEFAULTS.bestBall;
}

export function newGame(id: string, kind: DraftKind, interval: RoundInterval): DraftGame {
  return {
    id,
    kind,
    scoring: 'holes',
    allowancePct: defaultAllowance(kind, 'holes'),
    opponents: 'new',
    parts: everyNthHole(interval).map(newPart),
  };
}

/** The usual share follows the scoring until the organiser picks one of their own. */
export function withScoring(game: DraftGame, scoring: BestBallScoring): DraftGame {
  const untouched = game.allowancePct === defaultAllowance(game.kind, game.scoring);
  return {
    ...game,
    scoring,
    allowancePct: untouched ? defaultAllowance(game.kind, scoring) : game.allowancePct,
  };
}

/** A game on one stretch of holes, as in a template. */
export function gameOn(id: string, kind: DraftKind, holes: HoleRange): DraftGame {
  return { ...newGame(id, kind, 18), parts: [newPart(holes)] };
}

/** Do the two kinds use the same ball? A hole has one type of ball for the whole round. */
function sameBall(a: DraftKind, b: DraftKind): boolean {
  return isTeamBallKind(a) || isTeamBallKind(b) ? a === b : true;
}

/** The matches of a game that another game's holes push out. */
export type PushedOut = { game: DraftGame; parts: DraftPart[] };

/**
 * The matches that go when `next` is saved: those on its holes with another
 * type of ball. A match goes as a whole, also when only some of its holes are
 * taken. Empty = nothing is in the way.
 */
export function pushedOutBy(games: readonly DraftGame[], next: DraftGame): PushedOut[] {
  return games.flatMap((game) => {
    if (game.id === next.id || sameBall(game.kind, next.kind)) return [];
    const parts = game.parts.filter((part) => next.parts.some((own) => holesOverlap(own.holes, part.holes)));
    return parts.length > 0 ? [{ game, parts }] : [];
  });
}

/**
 * The round with `next` in it: added last, or in the place of the game with the
 * same id. What it pushes out is gone, and so is a game with no matches left.
 * The groups keep every swap that still means the same.
 */
export function withGame(
  round: { games: readonly DraftGame[]; groups: readonly DraftGroup[] },
  next: DraftGame,
): { games: DraftGame[]; groups: DraftGroup[] } {
  const gone = new Map(pushedOutBy(round.games, next).map(({ game, parts }) => [game.id, parts]));
  let groups: DraftGroup[] = [...round.groups];
  const games: DraftGame[] = [];
  for (const game of round.games) {
    const lost = gone.get(game.id) ?? [];
    const after =
      game.id === next.id ? next : { ...game, parts: game.parts.filter((part) => !lost.includes(part)) };
    if (game.id === next.id || lost.length > 0) groups = carrySwaps(groups, game, after);
    if (after.parts.length > 0) games.push(after);
  }
  if (!round.games.some((game) => game.id === next.id)) games.push(next);
  return { games, groups };
}

/** What names a part in every group. A part keeps its swaps while its holes stand. */
export function partKey(game: Pick<DraftGame, 'id'>, part: Pick<DraftPart, 'holes'>): string {
  return `${game.id}:${part.holes.from}-${part.holes.to}`;
}

export const matchesPerPart = (kind: DraftKind): 1 | 2 => (kind === 'singles' ? 2 : 1);

/** Matches and points in one group. */
export function draftTotals(games: readonly DraftGame[]): { matches: number; points: number } {
  let matches = 0;
  let points = 0;
  for (const game of games) {
    for (const part of game.parts) {
      matches += matchesPerPart(game.kind);
      points += matchesPerPart(game.kind) * part.winPoints;
    }
  }
  return { matches, points };
}

/** The app's own suggestion: every other part gets the other opponent. */
function suggestsOther(game: DraftGame, partIndex: number): boolean {
  return game.opponents === 'new' && partIndex % 2 === 1;
}

export type Pairing = { player1: string; player2: string };

/** The two singles on a part in one group. */
export function singlesOn(game: DraftGame, partIndex: number, group: DraftGroup): [Pairing, Pairing] {
  const swapped = group.swapped.includes(partKey(game, game.parts[partIndex]));
  const other = suggestsOther(game, partIndex) !== swapped;
  const [a, b] = group.team1;
  const [c, d] = group.team2;
  return other
    ? [{ player1: a, player2: d }, { player1: b, player2: c }]
    : [{ player1: a, player2: c }, { player1: b, player2: d }];
}

/** «Bytt»: the two singles on the part change opponents in this group. */
export function swapOpponents(group: DraftGroup, key: string): DraftGroup {
  const swapped = group.swapped.includes(key)
    ? group.swapped.filter((other) => other !== key)
    : [...group.swapped, key];
  return { ...group, swapped };
}

/**
 * The groups after a game is changed. A swap is kept as «not the app's
 * suggestion», so it means something else once the suggestion does. Another
 * choice of opponents is for the whole round: every swap in the game goes. When
 * a part only has a new number, a swapped part keeps the opponents it had.
 */
export function carrySwaps(groups: readonly DraftGroup[], before: DraftGame, after: DraftGame): DraftGroup[] {
  const suggestions = (game: DraftGame) =>
    new Map(game.parts.map((part, i) => [partKey(game, part), suggestsOther(game, i)]));
  const old = suggestions(before);
  const now = suggestions(after);
  const stands = (key: string) =>
    !old.has(key) || (before.opponents === after.opponents && old.get(key) === now.get(key));
  return groups.map((group) => ({ ...group, swapped: group.swapped.filter(stands) }));
}

const TEAM_BALL_FORMAT = {
  foursomes: 'foursomes_matchplay',
  greensome: 'greensome_matchplay',
} as const satisfies Record<TeamBallKind, TeamBallFormat>;

function matchType(game: DraftGame): RoundMatchType {
  if (isTeamBallKind(game.kind)) return TEAM_BALL_FORMAT[game.kind];
  if (game.kind === 'singles') return 'singles_matchplay';
  return game.scoring === 'holes' ? 'fourball_matchplay' : 'best_ball';
}

/** The holes with team ball, in order. Matches next to each other are one stretch. */
export function teamBallStretches(games: readonly DraftGame[]): TeamBallStretch[] {
  const byHole = new Map<number, TeamBallFormat>();
  for (const game of games) {
    if (!isTeamBallKind(game.kind)) continue;
    for (const { holes } of game.parts) {
      for (let hole = holes.from; hole <= holes.to; hole += 1) byHole.set(hole, TEAM_BALL_FORMAT[game.kind]);
    }
  }
  const stretches: TeamBallStretch[] = [];
  for (const [hole, format] of [...byHole].sort(([a], [b]) => a - b)) {
    const last = stretches.at(-1);
    if (last && last.to === hole - 1 && last.format === format) stretches[stretches.length - 1] = { ...last, to: hole };
    else stretches.push({ from: hole, to: hole, format });
  }
  return stretches;
}

/** The setup as the server takes it. */
export function toRoundSetup(games: readonly DraftGame[], groups: readonly DraftGroup[]): RoundSetup {
  const matches: RoundMatch[] = [];
  const sidesOf = new Map<string, (group: DraftGroup) => RoundGroup['sides'][string]>();
  for (const game of games) {
    game.parts.forEach((part, partIndex) => {
      const base = {
        type: matchType(game),
        holes: part.holes,
        winPoints: part.winPoints,
        tiePoints: part.tiePoints,
        allowancePct: game.allowancePct,
      };
      const key = partKey(game, part);
      if (game.kind !== 'singles') {
        matches.push({ id: key, ...base });
        sidesOf.set(key, (group) => ({ side1: group.team1, side2: group.team2 }));
        return;
      }
      for (const n of [0, 1] as const) {
        const id = `${key}:${n + 1}`;
        matches.push({ id, ...base });
        sidesOf.set(id, (group) => {
          const { player1, player2 } = singlesOn(game, partIndex, group)[n];
          return { side1: [player1], side2: [player2] };
        });
      }
    });
  }
  return {
    teamBall: teamBallStretches(games),
    matches,
    groups: groups.map((group) => ({
      players: [
        ...group.team1.map((userId) => ({ userId, team: 1 as const })),
        ...group.team2.map((userId) => ({ userId, team: 2 as const })),
      ],
      sides: Object.fromEntries([...sidesOf].map(([id, sides]) => [id, sides(group)])),
    })),
  };
}

export type GroupPlayer = { id: string; hcpIndex: number };

/** The players of a team in the order they are put in groups. */
export function orderPlayers(
  players: readonly GroupPlayer[],
  strategy: PairingStrategy,
  random: () => number = Math.random,
): string[] {
  if (strategy === 'handicap') {
    return [...players].sort((a, b) => a.hcpIndex - b.hcpIndex || a.id.localeCompare(b.id)).map((p) => p.id);
  }
  const ids = players.map((p) => p.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

/**
 * Two players from each team in every group. By handicap the best four play
 * together, and so on down. Whoever does not fill a group is in `left`.
 */
export function buildGroups(
  team1: readonly GroupPlayer[],
  team2: readonly GroupPlayer[],
  strategy: PairingStrategy,
  random: () => number = Math.random,
): { groups: DraftGroup[]; left: string[] } {
  const one = orderPlayers(team1, strategy, random);
  const two = orderPlayers(team2, strategy, random);
  const count = Math.floor(Math.min(one.length, two.length) / PLAYERS_PER_TEAM_IN_GROUP);
  const pair = (ids: readonly string[], i: number): [string, string] => [ids[i * 2], ids[i * 2 + 1]];
  return {
    groups: Array.from({ length: count }, (_, i) => ({ team1: pair(one, i), team2: pair(two, i), swapped: [] })),
    left: [...one.slice(count * 2), ...two.slice(count * 2)],
  };
}

/**
 * The groups after the player list has changed. A group stands while its four
 * players are still on their teams. Everybody else is grouped again, last.
 */
export function regroup(
  groups: readonly DraftGroup[],
  team1: readonly GroupPlayer[],
  team2: readonly GroupPlayer[],
  strategy: PairingStrategy,
  random?: () => number,
): { groups: DraftGroup[]; left: string[] } {
  const on = (team: readonly GroupPlayer[]) => new Set(team.map((p) => p.id));
  const one = on(team1);
  const two = on(team2);
  const standing = groups.filter((g) => g.team1.every((id) => one.has(id)) && g.team2.every((id) => two.has(id)));
  const placed = new Set(standing.flatMap((g) => [...g.team1, ...g.team2]));
  const free = (team: readonly GroupPlayer[]) => team.filter((p) => !placed.has(p.id));
  const added = buildGroups(free(team1), free(team2), strategy, random);
  return { groups: [...standing, ...added.groups], left: added.left };
}

/** Two players of the same team change places: between groups, or in from the ones left over. */
export function tradePlayers(
  groups: readonly DraftGroup[],
  left: readonly string[],
  a: string,
  b: string,
): { groups: DraftGroup[]; left: string[] } {
  const move = (id: string) => (id === a ? b : id === b ? a : id);
  return {
    groups: groups.map((g) => ({
      ...g,
      team1: [move(g.team1[0]), move(g.team1[1])],
      team2: [move(g.team2[0]), move(g.team2[1])],
    })),
    left: left.map(move),
  };
}

type SavedPart = DraftPart & {
  kind: DraftKind;
  scoring: BestBallScoring;
  allowancePct: number;
  /** Per group: the singles where team 1's first player meets team 2's second. */
  other: boolean[];
};

function kindOf(type: RoundMatchType): DraftKind {
  switch (type) {
    case 'singles_matchplay':
      return 'singles';
    case 'foursomes_matchplay':
      return 'foursomes';
    case 'greensome_matchplay':
      return 'greensome';
    default:
      return 'bestBall';
  }
}

function savedPartsOf(saved: SavedRound, groups: readonly DraftGroup[]): SavedPart[] {
  const parts: SavedPart[] = [];
  const sameKind = (m: SavedRoundMatch, n: SavedRoundMatch) =>
    m.type === n.type &&
    sameHoles(m.holes, n.holes) &&
    m.winPoints === n.winPoints &&
    m.tiePoints === n.tiePoints &&
    m.allowancePct === n.allowancePct;

  // A singles part is two matches between the same four. Which opponent each
  // one has is read from the match of team 1's first player.
  const rest = saved.groups.map((g) => [...g.matches]);
  const takePart = (groupIndex: number, like: SavedRoundMatch): boolean => {
    const matches = rest[groupIndex];
    const [first] = groups[groupIndex].team1;
    const own = matches.find((m) => sameKind(m, like) && (m.type !== 'singles_matchplay' || m.side1[0] === first));
    if (!own) return false;
    matches.splice(matches.indexOf(own), 1);
    if (own.type !== 'singles_matchplay') return false;
    const mate = matches.findIndex(
      (m) => sameKind(m, like) && m.side1[0] !== own.side1[0] && m.side2[0] !== own.side2[0],
    );
    if (mate >= 0) matches.splice(mate, 1);
    return own.side2[0] === groups[groupIndex].team2[1];
  };

  while (rest[0]?.length) {
    const like = rest[0][0];
    const before = rest[0].length;
    const other = groups.map((_, groupIndex) => takePart(groupIndex, like));
    if (rest[0].length === before) {
      // A match this model does not know (made by hand): skip it, never loop on it.
      rest[0].shift();
      continue;
    }
    const suggested = suggestMatchPoints(like.holes);
    parts.push({
      kind: kindOf(like.type),
      scoring: like.type === 'best_ball' ? 'strokes' : 'holes',
      holes: like.holes,
      winPoints: like.winPoints ?? suggested.winPoints,
      tiePoints: like.tiePoints ?? suggested.tiePoints,
      allowancePct: like.allowancePct,
      other,
    });
  }
  return parts;
}

/**
 * The groups to open. A save that was cut off before the old round was deleted
 * leaves two, and a player is in both. The newest one that has its matches is
 * the round, so the next save, which replaces every scorecard, clears it up.
 */
function wholeGroups(saved: SavedRound): SavedRound['groups'] {
  const whole = saved.groups.filter(
    (g) => g.team1.length === PLAYERS_PER_TEAM_IN_GROUP && g.team2.length === PLAYERS_PER_TEAM_IN_GROUP,
  );
  const placed = new Set<string>();
  const kept = new Set<SavedRound['groups'][number]>();
  const newestFirst = [...whole].reverse();
  // The matches are written before their players, so a match can stand without them.
  const complete = (g: SavedRound['groups'][number]) =>
    g.matches.length > 0 && g.matches.every((m) => m.side1.length > 0 && m.side2.length > 0);
  for (const group of [
    ...newestFirst.filter(complete),
    ...newestFirst.filter((g) => !complete(g)),
  ]) {
    const ids = [...group.team1, ...group.team2];
    if (ids.some((id) => placed.has(id))) continue;
    ids.forEach((id) => placed.add(id));
    kept.add(group);
  }
  return whole.filter((g) => kept.has(g));
}

/**
 * A saved round as the games it is made of. Parts of the same kind that do not
 * overlap become one game, the longest first, as the organiser adds them.
 * `rank` orders the two players of a team, as `buildGroups` did.
 */
export function draftFromSaved(
  saved: SavedRound,
  rank: (userId: string) => number,
): { games: DraftGame[]; groups: DraftGroup[] } {
  const ordered = (ids: string[]): [string, string] => {
    const [a, b] = [...ids].sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));
    return [a, b];
  };
  const whole = wholeGroups(saved);
  const groups: DraftGroup[] = whole.map((g) => ({ team1: ordered(g.team1), team2: ordered(g.team2), swapped: [] }));

  const parts = savedPartsOf({ ...saved, groups: whole }, groups).sort(
    (a, b) => b.holes.to - b.holes.from - (a.holes.to - a.holes.from) || a.holes.from - b.holes.from,
  );
  const layers: SavedPart[][] = [];
  for (const part of parts) {
    const layer = layers.find(
      (l) =>
        l[0].kind === part.kind &&
        l[0].scoring === part.scoring &&
        l[0].allowancePct === part.allowancePct &&
        l.every((p) => !holesOverlap(p.holes, part.holes)),
    );
    if (layer) layer.push(part);
    else layers.push([part]);
  }

  const swapped: string[][] = groups.map(() => []);
  const games = layers.map((layer, i): DraftGame => {
    layer.sort((a, b) => a.holes.from - b.holes.from);
    const [{ kind, scoring, allowancePct }] = layer;
    // The choice is for the whole round, so one group alone does not make it.
    const same =
      kind === 'singles' &&
      layer.length > 1 &&
      layer.every((p) => p.other.every((other, group) => other === layer[0].other[group]));
    const game: DraftGame = {
      id: `saved-${i}`,
      kind,
      scoring,
      allowancePct,
      opponents: same ? 'same' : 'new',
      parts: layer.map(({ holes, winPoints, tiePoints }) => ({ holes, winPoints, tiePoints })),
    };
    if (kind === 'singles') {
      layer.forEach((part, partIndex) => {
        part.other.forEach((other, groupIndex) => {
          if (other !== suggestsOther(game, partIndex)) swapped[groupIndex].push(partKey(game, part));
        });
      });
    }
    return game;
  });
  return { games, groups: groups.map((g, i) => ({ ...g, swapped: swapped[i] })) };
}
