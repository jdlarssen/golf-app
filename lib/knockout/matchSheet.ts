// The sheet for one match in a knockout (#3199): who met whom, how it ended, and
// every hole. The list, the board and the tree open the same one, and the web page gets it too.
//
// The rows come from `matchCard`, and what decided the match from the view, so the
// sheet and the list never say different things about it.
//
// Pure file, no server imports: the app bundles it through Metro.
import type { MiniCupMatchId } from '@/lib/games/miniCup';
import type { GameStatus } from '@/lib/games/status';
import { offCourseText, type MiniCupT, type MiniCupTextOptions } from '@/lib/leaderboard/miniCupText';
import type { MiniCupResult } from '@/lib/scoring/modes/miniCup';
import { canOpen, decideOf, named, resultOf, type KnockoutListOptions, type KnockoutListRow, type MatchAt } from './listText';
import type { MatchHole } from './matchCard';
import { isAnotherOrder, matchView, type KnockoutBallView, type KnockoutMatchView, type KnockoutView } from './view';

export type MatchSheetRow = Pick<MatchHole, 'hole' | 'strokes' | 'gets' | 'won'> & {
  /** «4», or «4/5» when the two have a par each. */
  par: string;
  /** «Hanne» and «1 opp», or «Likt» without a name. `null` on a hole that does not count. */
  standing: { name: string | null; text: string } | null;
  /** The match was won before this hole. */
  isAfter: boolean;
  /** The row as sentences for a screen reader. */
  label: string;
};

export type MatchSheet = {
  title: string;
  /** «Kvartfinale · hull 1–9» */
  about: string;
  /** «Eva vant 2&1 på hull 8» */
  result: string;
  /** What decided it off the course, or the holes that lack strokes. */
  why: string | null;
  corrected: string | null;
  /** `null` when neither has entered a stroke. */
  table: {
    names: [string, string];
    rows: MatchSheetRow[];
    /** The line over the holes that do not count, and the first of them. */
    after: { from: number; text: string } | null;
    /** «Får 1 slag på hullet», one for each number of dots in the table. */
    gets: { n: number; text: string }[];
  } | null;
  decide: KnockoutListRow['decide'];
};

/** `null` for a match that cannot be opened, also one that could a moment ago. */
export function matchSheet(
  view: KnockoutView,
  { gameId, matchId }: MatchAt,
  opts: Pick<KnockoutListOptions, 't' | 'nameOf' | 'canManage'>,
): MatchSheet | null {
  const ball = view.balls.find((b) => b.gameId === gameId);
  const match = ball?.matches.find((m) => m.id === matchId);
  return ball && match ? sheetOf(ball, match, decideOf(view, ball, match, opts), opts) : null;
}

/** One round as the phone has it, with the strokes it has. */
export type BoardBall = {
  gameId: string;
  status: GameStatus;
  result: MiniCupResult;
  /** The knockout the last time it was read. `null` for four players, and when the phone has not got it. */
  knockout: KnockoutView | null;
  canManage: boolean;
};

/**
 * The sheets the board can open, by match. The holes come from the phone, so they are
 * there without a connection. The knockout only adds what the phone cannot count itself:
 * whether round 2 is set up, and that this one was corrected after it.
 */
export function boardSheets(
  { gameId, status, result, knockout, canManage }: BoardBall,
  words: MiniCupTextOptions,
): Partial<Record<MiniCupMatchId, MatchSheet>> {
  const known = knockout?.balls.find((ball) => ball.gameId === gameId);
  // The strokes on the phone can be newer than the knockout: both have to say it.
  const changedAfterLock = Boolean(known?.changedAfterLock && known.order && isAnotherOrder(known.order, result.players));
  return Object.fromEntries(
    result.matches
      .flatMap((line) => matchView(result.bracket ?? null, line))
      .flatMap((match) => {
        const decide = knockout && known ? decideOf(knockout, { ...known, status }, match, { ...words, canManage }) : null;
        const sheet = sheetOf({ status, changedAfterLock }, match, decide, words);
        return sheet ? [[match.id, sheet]] : [];
      }),
  );
}

function sheetOf(
  ball: Pick<KnockoutBallView, 'status' | 'changedAfterLock'>,
  match: KnockoutMatchView,
  decide: MatchSheet['decide'],
  opts: MiniCupTextOptions,
): MatchSheet | null {
  if (!canOpen(match, decide)) return null;
  const { t, nameOf } = opts;
  // A match with strokes, or one to decide, has both players.
  const names = (match.sides as [string, string]).map(nameOf) as [string, string];
  return {
    title: t('versus', { a: names[0], b: names[1] }),
    about: t('section.match', { ...named(match.name), from: match.from, to: match.to }),
    ...outcome(ball, match, opts),
    corrected: ball.changedAfterLock ? t('list.corrected') : null,
    table: tableOf(match, names, t),
    decide,
  };
}

const holesOf = ({ holes = [] }: KnockoutMatchView) => holes;
const isPlayed = ({ strokes }: MatchHole) => !strokes.includes(null);

function outcome(ball: Pick<KnockoutBallView, 'status'>, match: KnockoutMatchView, opts: MiniCupTextOptions): Pick<MatchSheet, 'result' | 'why'> {
  const { t, nameOf } = opts;
  const { winnerUserId, decision, decidedOn, score, sides } = match;
  const last = holesOf(match).filter(isPlayed).at(-1)?.hole;
  if (winnerUserId !== null && decision) {
    const name = nameOf(winnerUserId);
    if (decision.by === 'play') {
      const won = t('otherWon', { name, margin: resultOf(match, t) ?? '' });
      return { result: decidedOn ? `${won} ${t('onHole', { hole: decidedOn })}` : won, why: null };
    }
    return {
      // Level is only level when every hole is played, so the last one is the end of the match.
      result: decision.by === 'organiser' ? t('aWon', { name }) : t('levelAfter', { hole: match.to }),
      why: offCourseText(match, match.name.name, opts),
    };
  }
  if (last === undefined) return { result: t('sheet.noBoth'), why: null };
  const up = score?.holesUp ?? 0;
  const leader = sides[up > 0 ? 0 : 1];
  return {
    result: up === 0 || leader === null ? t('levelAfter', { hole: last }) : t('otherLeads', { name: nameOf(leader), n: Math.abs(up), hole: last }),
    why: lacksText(
      holesOf(match).flatMap((row) => (!isPlayed(row) && (ball.status === 'finished' || row.hole < last) ? row.hole : [])),
      t,
    ),
  };
}

/** «Hull 17 og 18 mangler slag.» */
export function lacksText(holes: readonly number[], t: MiniCupT): string | null {
  return holes.length === 0 ? null : t('sheet.lacks', { n: holes.length, holes: join(holes, t) });
}

/** «4, 7 og 9» */
function join(numbers: readonly number[], t: MiniCupT): string {
  const last = numbers.at(-1) ?? 0;
  return numbers.length < 2 ? String(last) : t('sheet.and', { list: numbers.slice(0, -1).join(', '), last });
}

function tableOf(match: KnockoutMatchView, names: [string, string], t: MiniCupT): MatchSheet['table'] {
  const holes = holesOf(match);
  if (holes.every(({ strokes }) => strokes.every((n) => n === null))) return null;
  const { decidedOn, to } = match;
  const gets = [...new Set(holes.flatMap((row) => row.gets))].filter((n) => n > 0).sort((a, b) => a - b);
  const from = decidedOn ? decidedOn + 1 : null;
  return {
    names,
    rows: holes.map((row) => rowOf(row, names, from !== null && row.hole >= from, t)),
    // Won on the last hole, with one that lacks strokes before it: nothing comes after.
    after:
      from === null || from > to
        ? null
        : {
            from,
            text: t('sheet.after', { hole: from - 1, n: to - from + 1, holes: from === to ? from : `${from}–${to}` }),
          },
    gets: gets.map((n) => ({ n, text: t('sheet.gets', { n }) })),
  };
}

function rowOf(row: MatchHole, names: [string, string], isAfter: boolean, t: MiniCupT): MatchSheetRow {
  const { hole, strokes, gets, won, up } = row;
  const par = [...new Set(row.par)];
  const standing =
    up === null ? null : up === 0 ? { name: null, text: t('level') } : { name: names[up > 0 ? 0 : 1], text: t('up', { n: Math.abs(up) }) };
  const label = [
    t('sheet.spoken.hole', { hole, par: join(par, t) }),
    ...spokenStrokes(row, names, t),
    won !== null ? t('sheet.spoken.won', { name: names[won] }) : standing && t('sheet.spoken.halved'),
    standing && `${[standing.name, standing.text].filter(Boolean).join(' ')}.`,
    isAfter ? t('sheet.spoken.notCounted') : null,
  ];
  return { hole, strokes, gets, won, par: par.join('/'), standing, isAfter, label: label.filter(Boolean).join(' ') };
}

function spokenStrokes({ strokes, gets }: MatchHole, names: [string, string], t: MiniCupT): string[] {
  const say = (key: string, values?: Record<string, string | number>) => t(`sheet.spoken.${key}`, values);
  const nobody = strokes.every((n) => n === null);
  return [
    ...(nobody ? [say('notPlayed')] : []),
    ...names.flatMap((name, i) => {
      const n = strokes[i];
      if (n !== null) return gets[i] > 0 ? say('strokesGets', { name, n, gets: gets[i] }) : say('strokes', { name, n });
      return [...(nobody ? [] : [say('lacks', { name })]), ...(gets[i] > 0 ? [say('gets', { name, n: gets[i] })] : [])];
    }),
  ];
}
