// The words for Byttelag (#3209): the line on the hole page, the rows under it,
// the Home card, the board and the dialogs when a player withdraws. One home for
// web and app, so the two never word a round differently.
//
// The engine (`lib/scoring/modes/mixedRound.ts`) says what happened; this file
// picks the sentence. The sentences are the namespace `mixedRound` in
// `messages/*.json`: the web passes next-intl's `t`, the app its hand copy. A
// number that can be a half always goes through a plural's `#`, which writes it
// the way the language does.
//
// Pure file, no server imports: the app bundles it through Metro.

import {
  computeMixedRound,
  isCounted,
  mixedRoundStrokesOnHole,
  type MixedRoundHoleLine as HoleResult,
  type MixedRoundHoleMatch,
  type MixedRoundPartLine,
  type MixedRoundPartMatch,
  type MixedRoundPlayerLine,
  type MixedRoundResult,
} from '@/lib/scoring/modes/mixedRound';
import { MIXED_ROUND_HOLES, type MixedRoundConfig, type MixedRoundPart } from '@/lib/games/mixedRound';
import { isFourSeat } from '@/lib/games/fourSeats';
import type { HoleContest } from '@/lib/scoring/modes/holeContest';

export type MixedRoundT = (key: string, values?: Record<string, string | number>) => string;

export interface MixedRoundTextOptions {
  t: MixedRoundT;
  /** The name shown for a player. */
  nameOf: (userId: string) => string;
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

/** «Selma», «Selma og Tuva», «Selma, Tuva og Even». */
function listOf(items: readonly string[], t: MixedRoundT): string {
  if (items.length < 2) return items[0] ?? '';
  return t('list', { a: items.slice(0, -1).join(', '), b: items[items.length - 1] });
}

const namesOf = (userIds: readonly string[], { t, nameOf }: MixedRoundTextOptions) =>
  listOf(userIds.map(nameOf), t);

const rangeOf = (from: number, to: number) => (from === to ? `${from}` : `${from}–${to}`);

/** Hole numbers in order, as «7», «4–5» or «7 og 13–18». */
export function holeList(holes: readonly number[], t: MixedRoundT): string {
  const ranges: [number, number][] = [];
  for (const hole of holes) {
    const last = ranges.at(-1);
    if (last && last[1] === hole - 1) last[1] = hole;
    else ranges.push([hole, hole]);
  }
  return listOf(ranges.map(([from, to]) => rangeOf(from, to)), t);
}

// ---------------------------------------------------------------------------
// The hole page
// ---------------------------------------------------------------------------

export interface MixedRoundHoleText {
  title: string;
  /** One line, or two with a line break when the points are one sum for the part. */
  sub: string;
  /** The two short lines to the right: «Hull 10:» «nye lag». `null` in the last part. */
  side: [string, string] | null;
}

/** The hole, its part and the match the player is in. `null` when they are not in the round. */
function placeOnHole(result: MixedRoundResult, holeNumber: number, userId: string) {
  const hole = result.holes.find((h) => h.holeNumber === holeNumber);
  const match = hole?.matches.find((m) => m.sides.some((side) => side.includes(userId)));
  if (!hole || !match) return null;
  const { part } = result.parts[hole.partIndex];
  const own = match.sides.find((side) => side.includes(userId)) as string[];
  return {
    hole,
    part,
    match,
    partner: own.find((id) => id !== userId) ?? null,
    others: match.sides.filter((side) => side !== own).flat(),
  };
}

/**
 * The line under the hole number: who the player plays with or against, what the
 * hole gives, and what comes next. It never says how the round stands.
 * `standingsHidden`: the points moved here are left out, since they tell that the
 * hole before was level. `hasScore`: a withdrawn player without a score on the
 * hole is out of it, and is no longer someone to play with or against.
 */
export function mixedRoundHoleLine(
  result: MixedRoundResult,
  opts: MixedRoundTextOptions &
    HasScore & { userId: string; holeNumber: number; standingsHidden: boolean },
): MixedRoundHoleText | null {
  const { t, nameOf, userId, holeNumber } = opts;
  const place = placeOnHole(result, holeNumber, userId);
  if (!place) return null;
  const { hole, part, match, partner, others } = place;
  const next = result.parts[hole.partIndex + 1]?.part;

  const isOut = outOfHole(result, opts);
  const gone = others.filter(isOut);
  const withdrawn = () => t('hasWithdrawn', { names: namesOf(gone, opts), count: gone.length });

  let title: string;
  let game: string;
  if (part.game === 'best_ball') {
    title = partner === null || isOut(partner) ? t('playAlone') : t('playWith', { name: nameOf(partner) });
    game =
      gone.length === others.length
        ? withdrawn()
        : t('bestBallAgainst', { names: namesOf(others.filter((id) => !isOut(id)), opts) });
  } else if (part.game === 'singles') {
    title = gone.length > 0 ? withdrawn() : t('playAgainst', { name: nameOf(others[0]) });
    game = t('single');
  } else {
    title = t('all');
    game = t(result.scoring === 'net' ? 'lowestNet' : 'lowestGross');
  }

  return {
    title,
    sub:
      match.contest.status === 'none'
        ? t('noPointsOnHole')
        : `${game}${part.per === 'part' ? '\n' : ' · '}${pointsText(result, place, opts)}`,
    side: next ? [t('holeLabel', { hole: next.from }), t(`next.${changeTo(part, next)}`)] : null,
  };
}

interface HasScore {
  /** Whether the player has a score on the hole. */
  hasScore: (userId: string) => boolean;
}

/** Whether a player is out of the hole: withdrawn, with no score on it. */
function outOfHole({ players }: MixedRoundResult, { hasScore }: HasScore) {
  const withdrawn = new Set(players.filter((p) => p.withdrawn).map((p) => p.userId));
  return (userId: string) => withdrawn.has(userId) && !hasScore(userId);
}

function pointsText(
  result: MixedRoundResult,
  { hole, part }: NonNullable<ReturnType<typeof placeOnHole>>,
  { t, standingsHidden }: { t: MixedRoundT; standingsHidden: boolean },
): string {
  if (part.per === 'part') {
    return t('pointsForPart', { n: part.points, holes: rangeOf(part.from, part.to) });
  }
  if (!hole.carriedPoints || standingsHidden) return t('points', { n: hole.ownPoints });
  const from = holesMovedFrom(result, hole);
  return t('pointsMoved', {
    n: hole.ownPoints + hole.carriedPoints,
    moved: hole.carriedPoints,
    count: from.length,
    holes: holeList(from, t),
  });
}

/** The level holes right before this one, whose points moved here. */
function holesMovedFrom(result: MixedRoundResult, hole: HoleResult): number[] {
  const from: number[] = [];
  let before = result.holes.find((h) => h.holeNumber === hole.holeNumber - 1);
  while (before?.partIndex === hole.partIndex && before.matches[0].contest.status === 'tied') {
    from.unshift(before.holeNumber);
    const { holeNumber } = before;
    before = result.holes.find((h) => h.holeNumber === holeNumber - 1);
  }
  return from;
}

/** What is new in the next part: who is with or against whom when the game goes on, or else the game. */
function changeTo(part: MixedRoundPart, next: MixedRoundPart): 'teams' | 'opponent' | MixedRoundPart['game'] {
  if (part.game === 'best_ball' && next.game === 'best_ball' && part.pairing !== next.pairing) return 'teams';
  if (part.game === 'singles' && next.game === 'singles' && part.pairing !== next.pairing) return 'opponent';
  return next.game;
}

/**
 * The line under a player's name on the hole page, seen by `viewerId`: «På laget
 * ditt · får 1 slag», «Møter deg», «Får 1 slag». `null` when there is nothing to say.
 * Nobody is said to meet or play with a player who is out of the hole.
 */
export function mixedRoundSeatLine(
  result: MixedRoundResult,
  opts: MixedRoundTextOptions & HasScore & { userId: string; viewerId: string; holeNumber: number },
): string | null {
  const { t, nameOf, userId, viewerId, holeNumber } = opts;
  const place = placeOnHole(result, holeNumber, userId);
  if (!place) return null;
  const { part, partner, others } = place;
  const isOut = outOfHole(result, opts);
  let who: string | null = null;
  if (part.game === 'singles' && !isOut(userId) && !isOut(others[0])) {
    who = t('seat.meets', { who: others[0] === viewerId ? 'you' : 'other', name: nameOf(others[0]) });
  } else if (partner === viewerId && !isOut(userId)) {
    who = t('seat.partner');
  }
  const strokes = mixedRoundStrokesOnHole(result, userId, holeNumber) ?? 0;
  if (strokes === 0) return who;
  return who === null
    ? t('seat.getsAlone', { n: strokes })
    : `${who} · ${t('seat.gets', { n: strokes })}`;
}

/**
 * Said under the rows when somebody has a score and the player's own match still
 * lacks one. In best ball one score per team is enough, so it is not said there.
 * Nor when only withdrawn players lack one: nobody can enter it.
 */
export function mixedRoundMissingScoreHint(
  result: MixedRoundResult,
  opts: HasScore & { t: MixedRoundT; userId: string; holeNumber: number },
): string | null {
  const place = placeOnHole(result, opts.holeNumber, opts.userId);
  if (!place || place.part.game === 'best_ball' || place.match.contest.status !== 'open') return null;
  const inMatch = place.match.sides.flat();
  const isOut = outOfHole(result, opts);
  const canStillCount = inMatch.some((id) => !opts.hasScore(id) && !isOut(id));
  return canStillCount && inMatch.some(opts.hasScore)
    ? opts.t('needsAllScores', { game: place.part.game })
    : null;
}

// ---------------------------------------------------------------------------
// Home, the board and the result
// ---------------------------------------------------------------------------

/** Whether the places say anything yet: with 0 to all of them, everyone would be first. */
export function mixedRoundHasPlaces({ players }: MixedRoundResult): boolean {
  return players.some((p) => p.rank !== null && p.points > 0);
}

const placeText = ({ rank, tiedWith }: MixedRoundPlayerLine, t: MixedRoundT) =>
  t(tiedWith.length > 0 ? 'placeShared' : 'place', { rank: rank as number });

/** The Home card: «1. plass», and «av 4 spillere» over «6 poeng etter 12 hull». */
export function mixedRoundHomeLine(
  result: MixedRoundResult,
  { t, userId }: { t: MixedRoundT; userId: string },
): { title: string; sub: string } | null {
  const me = result.players.find((p) => p.userId === userId);
  if (!me || me.rank === null || result.holesCounted === 0 || !mixedRoundHasPlaces(result)) return null;
  const size = result.players.filter((p) => p.rank !== null).length;
  return {
    title: placeText(me, t),
    sub: `${t('ofPlayers', { size })}\n${t('pointsAfter', { n: me.points, holes: result.holesCounted })}`,
  };
}

export interface MixedRoundBoardPlayer {
  userId: string;
  name: string;
  /** `null` for a withdrawn player, and for all of them while nobody has a point. */
  rank: number | null;
  /** The points as they are written. */
  points: string;
  /** The row as one sentence for a screen reader. */
  label: string;
}

export interface MixedRoundBoardPart {
  /** «1–9», or «9» for one hole. */
  holes: string;
  game: string;
  /** Seat 1 to 4: the points, «–» for none, `null` while the player's match is still going. */
  cells: { userId: string; points: string | null }[];
  /** Who leads the matches that are still going, or that the part gave no points. */
  notes: string[];
  label: string;
}

export interface MixedRoundBoard {
  /** «Etter 12 hull». `null` when there are strokes, but no hole is done. */
  after: string | null;
  players: MixedRoundBoardPlayer[];
  withdrawn: MixedRoundBoardPlayer[];
  /** The names over the columns, seat 1 to 4. */
  columns: { userId: string; name: string }[];
  parts: MixedRoundBoardPart[];
  /** «Hull 7 mangler score og teller ikke.» */
  missing: string | null;
}

/**
 * The board during the round and after it. `anyStrokes`: whether anyone has
 * entered a stroke, on any hole. `finished`: the round is over, so nobody leads
 * and no hole is left.
 */
export function mixedRoundBoard(
  result: MixedRoundResult,
  opts: MixedRoundTextOptions & { anyStrokes: boolean; finished: boolean },
): MixedRoundBoard {
  const { t, nameOf, anyStrokes, finished } = opts;
  const hasPlaces = mixedRoundHasPlaces(result);
  const row = (player: MixedRoundPlayerLine): MixedRoundBoardPlayer => {
    const name = nameOf(player.userId);
    const placed = hasPlaces && player.rank !== null;
    const said = `${name}, ${t('points', { n: player.points })}`;
    return {
      userId: player.userId,
      name,
      rank: placed ? player.rank : null,
      points: t('figure', { n: player.points }),
      label: placed ? `${placeText(player, t)}. ${said}` : said,
    };
  };
  const seats = [...result.players].sort((a, b) => a.seat - b.seat).map((p) => p.userId);
  return {
    after:
      result.holesCounted > 0
        ? t('afterHoles', { n: result.holesCounted })
        : anyStrokes
          ? null
          : t('noHoles'),
    players: result.players.filter((p) => !p.withdrawn).map(row),
    withdrawn: result.players.filter((p) => p.withdrawn).map(row),
    columns: seats.map((userId) => ({ userId, name: nameOf(userId) })),
    parts: result.parts
      .filter((_, i) => hasStarted(result, i))
      .map((line) => partRow(line, seats, opts)),
    missing: missingText(result, { t, finished }),
  };
}

/** Whether a match on one of the holes is won, level or without points. */
const hasStarted = ({ holes }: MixedRoundResult, partIndex: number) =>
  holes.some(
    (h) => h.partIndex === partIndex && h.matches.some(({ contest }) => contest.status !== 'open'),
  );

/**
 * The open holes the players have gone past, or all of them once the round is
 * over. In singles one match may be done while the other lacks a score.
 */
function missingText(
  { holes }: MixedRoundResult,
  { t, finished }: { t: MixedRoundT; finished: boolean },
): string | null {
  const lastCounted = finished ? Infinity : (holes.filter(isCounted).at(-1)?.holeNumber ?? 0);
  const open = holes.filter(
    (h) => h.holeNumber < lastCounted && h.matches.some(({ contest }) => contest.status === 'open'),
  );
  const oneIsDone = ({ matches }: HoleResult) =>
    matches.some(({ contest }) => contest.status === 'won' || contest.status === 'tied');
  const sentence = (key: 'missing' | 'missingInOne', of: HoleResult[]) =>
    of.length > 0 ? [t(key, { count: of.length, holes: holeList(of.map((h) => h.holeNumber), t) })] : [];
  return (
    [
      ...sentence('missing', open.filter((hole) => !oneIsDone(hole))),
      ...sentence('missingInOne', open.filter(oneIsDone)),
    ].join(' ') || null
  );
}

/**
 * Whether a match can still give points. One sum for the part goes away when the
 * holes a withdrawal took the points off could have changed who won the most.
 */
function canGivePoints(part: MixedRoundPart, { holesWon, holesLeft, openHoles }: MixedRoundPartMatch): boolean {
  if (holesLeft === 0) return false;
  const lost = openHoles - holesLeft;
  if (part.per === 'hole' || lost === 0) return true;
  const [most, nextMost] = [...holesWon].sort((a, b) => b - a);
  return most - nextMost + holesLeft > lost;
}

function partRow(
  { part, matches, points }: MixedRoundPartLine,
  seats: readonly string[],
  opts: MixedRoundTextOptions & { finished: boolean },
): MixedRoundBoardPart {
  const { t, nameOf, finished } = opts;
  const canGive = finished ? [] : matches.filter((m) => canGivePoints(part, m));
  // A part with points per hole shows them as they come. One sum waits for its match.
  const going = part.per === 'part' ? canGive.filter((m) => !m.decided) : [];
  const waits = (userId: string) => going.some((m) => m.sides.flat().includes(userId));

  const cells = seats.map((userId) => ({
    userId,
    points: waits(userId) ? null : points[userId] > 0 ? t('figure', { n: points[userId] }) : '–',
  }));
  const notes = going.map((match) => standingOf(part, match, opts));
  if (canGive.length === 0 && seats.every((userId) => points[userId] === 0)) notes.push(t('partWithoutPoints'));

  const holes = rangeOf(part.from, part.to);
  const game = t(`game.${part.game}`);
  const shown = cells
    .filter((cell) => cell.points !== null)
    .map(({ userId }) => `${nameOf(userId)} ${t('figure', { n: points[userId] })}`);
  return {
    holes,
    game,
    cells,
    notes,
    label: [
      `${t('holesLabel', { count: part.to - part.from + 1, holes })}, ${game}`,
      ...(shown.length > 0 ? [shown.join(', ')] : []),
      ...notes.map((note) => note.replace(/\.$/, '')),
    ].join('. '),
  };
}

/** «Selma og Aksel leder med 1 hull. 4 hull igjen.»: how a match with one sum stands. */
function standingOf(
  part: MixedRoundPart,
  { sides, holesWon, holesLeft }: MixedRoundPartMatch,
  opts: MixedRoundTextOptions,
): string {
  const { t, nameOf } = opts;
  const [most, nextMost] = [...holesWon].sort((a, b) => b - a);
  const leaders = sides.filter((_, side) => holesWon[side] === most);
  const left = holesLeft;

  if (leaders.length === 1) {
    const [leader] = leaders;
    const n = most - nextMost;
    if (part.game === 'singles') {
      const other = sides.find((side) => side !== leader) as string[];
      return t('standing.leadsAgainst', { name: nameOf(leader[0]), other: nameOf(other[0]), n, left });
    }
    return t('standing.leads', { names: namesOf(leader, opts), count: leader.length, n, left });
  }
  if (part.game === 'best_ball') return t('standing.teamsLevel', { left });
  if (part.game === 'all' && leaders.length === sides.length) return t('standing.allLevel', { left });
  return t(part.game === 'singles' ? 'standing.level' : 'standing.sharedLead', {
    names: namesOf(leaders.flat(), opts),
    left,
  });
}

// ---------------------------------------------------------------------------
// When a player withdraws
// ---------------------------------------------------------------------------

export interface MixedRoundScore {
  userId: string;
  holeNumber: number;
  gross: number | null;
}

/**
 * The holes a player has no score on, from hole 1 to the last hole anyone has one
 * on. The app does not know which hole a player withdrew on, so the dialog asks
 * for the scores before it is done.
 */
export function holesMissingFor(
  scores: readonly MixedRoundScore[],
  userId: string,
): number[] {
  const entered = scores.filter((s) => s.gross !== null);
  const own = new Set(entered.filter((s) => s.userId === userId).map((s) => s.holeNumber));
  const last = Math.max(0, ...entered.map((s) => s.holeNumber));
  return Array.from({ length: last }, (_, i) => i + 1).filter((hole) => !own.has(hole));
}

/**
 * «Even mangler score på hull 7. …», or «Du mangler …» without a name. `null` when
 * none is missing. A delivered card is locked, so it must be opened first.
 */
export function missingScoresText(
  holes: readonly number[],
  name: string | null,
  t: MixedRoundT,
  delivered = false,
): string | null {
  if (holes.length === 0) return null;
  return t(delivered ? 'withdraw.missingDelivered' : 'withdraw.missing', {
    who: name === null ? 'you' : 'other',
    name: name ?? '',
    count: holes.length,
    holes: holeList(holes, t),
  });
}

/** The round as it is before the withdrawal, or before it is finished. */
export interface RoundToLeave {
  /** `null` when they could not be fetched. */
  scores: readonly MixedRoundScore[] | null;
  /** `null` when the stored setup could not be read. */
  config: MixedRoundConfig | null;
  players: readonly {
    userId: string;
    /** 1 to 4. The engine leaves out a player without one, and so does the text. */
    seat: number | null;
    withdrawn: boolean;
    delivered: boolean;
  }[];
}

/** The one who withdraws. `name` is `null` for the reader. */
export interface PlayerLeaving {
  userId: string;
  name: string | null;
}

/** The last hole the player has a score on, or 0. The engine takes them to have played to it. */
export function lastScoredHole(scores: readonly MixedRoundScore[], userId: string): number {
  return Math.max(0, ...scores.filter((s) => s.userId === userId && s.gross !== null).map((s) => s.holeNumber));
}

/**
 * The engine's answer to which holes a match is still played on. That does not
 * depend on the strokes a player gets, so a plain course will do; who won a hole
 * does, so nothing else may be read from it.
 */
function holesInPlay({ scores, config, players }: RoundToLeave, leaving?: string) {
  const { holes } = computeMixedRound(config, {
    players: players.map((p) => ({ userId: p.userId, teamNumber: p.seat ?? 0, flightNumber: 1, courseHandicap: 0 })),
    holes: Array.from({ length: MIXED_ROUND_HOLES }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
    scores: [...(scores ?? [])],
    withdrawnUserIds: players.filter((p) => p.withdrawn || p.userId === leaving).map((p) => p.userId),
  });
  const last = (is: (status: HoleContest['status']) => boolean) =>
    Math.max(0, ...holes.filter((h) => h.matches.some((m) => is(m.contest.status))).map((h) => h.holeNumber));
  return {
    isScored: holes.length > 0,
    /** The last hole that gives points, or still can. */
    end: last((status) => status !== 'none'),
    /** The last hole that is settled. */
    settled: last((status) => status === 'won' || status === 'tied'),
  };
}

/**
 * «Poengene til og med hull 6 står. …»: what the withdrawal takes away, or `null`
 * when it takes nothing. The engine is asked before and after it. A player shares
 * in the points through their last hole with a score. After the withdrawal the
 * round may end for everybody: it stops, or only one is left. Then the text says
 * so, also before anyone has played further. It says «no points for the holes»,
 * since a part with one sum can still count for the player.
 *
 * `ending`: the round is finished at the same time, so no hole is left to play.
 */
export function pointsAfterWithdrawal(
  round: RoundToLeave,
  { userId, name }: PlayerLeaving,
  t: MixedRoundT,
  { ending = false }: { ending?: boolean } = {},
): string | null {
  const { scores, config, players } = round;
  const stops = config?.withdrawal === 'stop';
  const say = (key: string, values: Record<string, string | number> = {}) =>
    t(`withdraw.points.${key}`, { who: name === null ? 'you' : 'other', name: name ?? '', ...values });

  if (scores === null) {
    const isFirst = !players.some((p) => p.withdrawn && isFourSeat(p.seat));
    const rest = stops && isFirst && !ending ? [say('restForAll', { same: 'yes', end: 0 })] : [];
    return [say('unknown'), ...rest].join(' ');
  }

  const before = holesInPlay(round);
  const after = holesInPlay(round, userId);
  if (!before.isScored) return null;
  const hole = lastScoredHole(scores, userId);
  const lastPlayed = Math.max(0, ...players.filter((p) => isFourSeat(p.seat)).map((p) => lastScoredHole(scores, p.userId)));
  const { end } = after;

  /** A hole that is settled now gives nobody points after the withdrawal. */
  const takesFromAll = stops || before.settled > end;
  const endsForAll = end < Math.min(before.end, ending ? lastPlayed : MIXED_ROUND_HOLES) && (!ending || takesFromAll);
  const endsForPlayer = hole < Math.min(before.end, lastPlayed);
  if (!endsForAll) {
    if (!endsForPlayer) return null;
    return hole === 0 ? say('none') : `${say('kept', { hole })} ${say('restForPlayer')}`;
  }
  if (end === 0) return say('nobody');
  const rest = say(takesFromAll ? 'restForAll' : 'noMore', { same: hole === end ? 'yes' : 'no', end });
  if (hole === 0) return `${say('none')} ${rest}`;
  return [say('kept', { hole }), hole < end && say('restForPlayer'), rest].filter(Boolean).join(' ');
}

/** What the dialog says before a player withdraws, or before the organiser withdraws them. */
export function withdrawalText(round: RoundToLeave, player: PlayerLeaving, t: MixedRoundT): string {
  const points = pointsAfterWithdrawal(round, player, t);
  return t(player.name === null ? 'withdraw.self' : 'withdraw.organiser', {
    name: player.name ?? '',
    lost: points === null ? 'no' : 'yes',
    points: points ?? '',
  });
}

/**
 * «Hull 5 mangler score fra Even. Avslutter du nå, gir hullet ingen poeng.»: what
 * the open holes cost when every card is in. `result` is the round as the engine
 * scores it now, so in best ball a partner's score is enough. In a part with one
 * sum the open holes can take the whole sum, and nothing when it is won already.
 * Points moved to an open hole are lost with it. The holes after the last one with
 * a score are not played.
 */
export function openHoleNotes(
  result: MixedRoundResult,
  { scores, config, players }: RoundToLeave,
  nameOf: (userId: string) => string,
  t: MixedRoundT,
): string[] {
  const seated = players.filter((p) => isFourSeat(p.seat));
  if (scores === null || !seated.every((p) => p.withdrawn || p.delivered)) return [];
  const entered = new Set(scores.filter((s) => s.gross !== null).map((s) => `${s.userId}#${s.holeNumber}`));
  const lastPlayed = Math.max(0, ...seated.map((p) => lastScoredHole(scores, p.userId)));
  // In a round that stops, a withdrawn player is in on every hole up to there.
  const isOut = (id: string) =>
    config?.withdrawal !== 'stop' && seated.some((p) => p.userId === id && p.withdrawn);
  const lackingIn = ({ sides }: MixedRoundHoleMatch, holeNumber: number) =>
    sides
      .filter((side) => !side.some((id) => entered.has(`${id}#${holeNumber}`)))
      .flat()
      .filter((id) => !isOut(id));

  interface Loss {
    holes: number[];
    lacking: string[];
    /** «1–6» when the whole part is lost. */
    part: string;
    /** The other match in the part still gives points. */
    oneMatch: boolean;
    movedFrom: number[];
  }
  const played = result.holes.filter((h) => h.holeNumber <= lastPlayed);

  const lossOfPart = ({ part, matches }: MixedRoundPartLine, partIndex: number): Loss[] => {
    const losses = matches.map((match, m) => {
      const open = played.filter((h) => h.partIndex === partIndex && h.matches[m].contest.status === 'open');
      return {
        holes: match.decided ? [] : open.map((h) => h.holeNumber),
        lacking: match.decided ? [] : [...new Set(open.flatMap((h) => lackingIn(h.matches[m], h.holeNumber)))],
        part: rangeOf(part.from, part.to),
        oneMatch: matches.length > 1,
        movedFrom: [],
      };
    });
    if (losses.length < 2 || losses.some((loss) => loss.holes.length === 0)) {
      return losses.filter((loss) => loss.holes.length > 0);
    }
    const holes = [...new Set(losses.flatMap((loss) => loss.holes))].sort((a, b) => a - b);
    return [{ ...losses[0], holes, lacking: losses.flatMap((loss) => loss.lacking), oneMatch: false }];
  };

  const lossesOfHoles = (partIndex: number): Loss[] => {
    const losses: Loss[] = [];
    for (const hole of played.filter((h) => h.partIndex === partIndex)) {
      const open = hole.matches.filter(({ contest }) => contest.status === 'open');
      if (open.length === 0) continue;
      const lacking = open.flatMap((match) => lackingIn(match, hole.holeNumber));
      const oneMatch = hole.matches.some(({ contest }) => contest.status === 'won' || contest.status === 'tied');
      const movedFrom = hole.carriedPoints ? holesMovedFrom(result, hole) : [];
      const same = losses.find(
        (l) =>
          movedFrom.length + l.movedFrom.length === 0 && l.oneMatch === oneMatch && l.lacking.join() === lacking.join(),
      );
      if (same) same.holes.push(hole.holeNumber);
      else losses.push({ holes: [hole.holeNumber], lacking, part: '', oneMatch, movedFrom });
    }
    return losses;
  };

  return result.parts
    .flatMap((line, i) => (line.part.per === 'part' ? lossOfPart(line, i) : lossesOfHoles(i)))
    .map(({ holes, lacking, part, oneMatch, movedFrom }) =>
      t('openAtEnd', {
        holes: holeList(holes, t),
        count: holes.length,
        names: namesOf(lacking, { t, nameOf }),
        what: part === '' ? 'hole' : 'part',
        part,
        one: oneMatch ? 'yes' : 'no',
        moved: movedFrom.length > 0 ? 'yes' : 'no',
        movedFrom: holeList(movedFrom, t),
      }),
    );
}
