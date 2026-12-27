// The words for a minicup (#3199): the line on the hole page, the rows under
// it, the Home card and the four matches on the board. One home for web and
// app, so the two never word a match differently.
//
// The engine (`lib/scoring/modes/miniCup.ts`) says what happened; this file
// picks the sentence. The sentences are the namespace `miniCup` in
// `messages/*.json`: the web passes next-intl's `t`, the app its hand copy.
//
// Pure file, no server imports: the app bundles it through Metro.

import type {
  MiniCupDecision,
  MiniCupMatchLine,
  MiniCupResult,
} from '@/lib/scoring/modes/miniCup';
import type { MatchplayHoleRow } from '@/lib/scoring/modes/types';
import type { MiniCupMatchId } from '@/lib/games/miniCup';

export type MiniCupT = (key: string, values?: Record<string, string | number>) => string;

export interface MiniCupTextOptions {
  t: MiniCupT;
  /** The name shown for a player. */
  nameOf: (userId: string) => string;
}

/** The same words for a screen reader, which reads a middle dot out loud. */
export const spokenText = (text: string) => text.replaceAll(' · ', ', ');

type KnownMatch = MiniCupMatchLine & {
  sides: [string, string];
  match: NonNullable<MiniCupMatchLine['match']>;
};

const isSemifinal = (id: MiniCupMatchId) => id === 'sf1' || id === 'sf2';
/** «semifinal», «final» or «bronze»: the select value of the sentences that name the match. */
const kindOf = (id: MiniCupMatchId) => (isSemifinal(id) ? 'semifinal' : id);

function isKnown(line: MiniCupMatchLine | undefined): line is KnownMatch {
  return line != null && line.match !== null && line.sides[0] !== null && line.sides[1] !== null;
}

const isPlayed = (row: MatchplayHoleRow) => row.side1Gross !== null && row.side2Gross !== null;
const covers = (line: MiniCupMatchLine, hole: number) => hole >= line.from && hole <= line.to;
const opponentOf = ({ sides }: KnownMatch, userId: string) => (sides[0] === userId ? sides[1] : sides[0]);

/** The last hole both have a score on, or `null` before the first. */
function throughHole({ match }: KnownMatch): number | null {
  return match.holes.filter(isPlayed).at(-1)?.holeNumber ?? null;
}

/** Holes up seen from the player; negative when they are down. */
function leadOf({ sides, match }: KnownMatch, userId: string): number {
  return sides[0] === userId ? match.holesUp : -match.holesUp || 0;
}

/** «2&1», «1 opp», or «Likt» for a match the tie rule decided. Empty without a result. */
function marginOf({ match }: KnownMatch, t: MiniCupT): string {
  const result = match.result;
  if (!result) return '';
  if (result.winner === 'tied') return t('level');
  return result.remainingAtDecision > 0 ? result.formatted : t('up', { n: result.marginUp });
}

/**
 * The hole a match was won on, or `null` when it went the distance. The engine
 * counts holes in the match (`decidedAtHole`), so hole 7 of the final is hole 16.
 */
function decidedEarlyOn({ match }: KnownMatch): number | null {
  const result = match.result;
  if (!result || result.remainingAtDecision === 0) return null;
  return match.holes.filter(isPlayed)[result.decidedAtHole - 1]?.holeNumber ?? null;
}

/**
 * How a match without a winner on the course was decided: «Tuva og Even endte
 * likt. Tuva vant et hull sist.», with «Du» for the reader, or that the
 * organiser decided it.
 */
function decidedOffCourse(line: KnownMatch, me: string | null, { t, nameOf }: MiniCupTextOptions): string {
  if (line.decision?.by === 'organiser') return t('byOrganiser');
  const winner = line.winnerUserId as string;
  const loser = line.loserUserId as string;
  const how = t(`tieShort.${(line.decision as MiniCupDecision).by}`, {
    who: winner === me ? 'you' : 'other',
    name: nameOf(winner),
  });
  const both =
    winner === me || loser === me
      ? t('youEndedLevel', { name: nameOf(winner === me ? loser : winner) })
      : t('endedLevel', { a: nameOf(winner), b: nameOf(loser) });
  return `${both} ${how}`;
}

// ---------------------------------------------------------------------------
// The hole page and the Home card
// ---------------------------------------------------------------------------

export interface MiniCupHoleLine {
  title: string;
  /** `null` when the title says it all. */
  sub: string | null;
  /** The two short lines to the right: «Hull 10:» «finaler», or «Bronse:» «Aksel mot Even». */
  side: [string, string] | null;
}

/**
 * The line under the hole number: who the player meets on this hole, and how the
 * match stands. `null` when there is nothing to say: the player is not in the
 * cup, or the setup could not be read.
 *
 * `finished`: the round is over, so no line promises a final that will not come.
 * Before the start and during the round it still will.
 */
export function miniCupHoleLine(
  result: MiniCupResult,
  opts: MiniCupTextOptions & { userId: string; holeNumber: number; finished?: boolean },
): MiniCupHoleLine | null {
  const { userId, holeNumber, finished = false } = opts;
  const semifinal = result.matches.find((m) => isSemifinal(m.id) && m.sides.includes(userId));
  if (!isKnown(semifinal)) return null;
  if (covers(semifinal, holeNumber)) return semifinalLine(result, semifinal, opts);

  const here = result.matches.filter((m) => covers(m, holeNumber));
  const mine = here.find((m) => m.sides.includes(userId));
  if (isKnown(mine)) {
    const other = here.find((m) => m !== mine);
    return finalLine(result, mine, isKnown(other) ? other : null, opts);
  }
  return here.length > 0 && !finished ? waitingLine(result, semifinal, opts) : null;
}

function standingLine(line: KnownMatch, userId: string, { t, nameOf }: MiniCupTextOptions): string {
  const hole = throughHole(line);
  if (hole === null) return t('startsNow');
  const lead = leadOf(line, userId);
  if (lead === 0) return t('levelAfter', { hole });
  if (lead > 0) return t('youLead', { n: lead, hole });
  return t('otherLeads', { name: nameOf(opponentOf(line, userId)), n: -lead, hole });
}

function semifinalLine(
  result: MiniCupResult,
  line: KnownMatch,
  opts: MiniCupTextOptions & { userId: string; finished?: boolean },
): MiniCupHoleLine {
  const { t, nameOf, userId, finished = false } = opts;
  const from = line.to + 1;
  if (line.status !== 'decided') {
    return {
      title: t('against', { match: 'semifinal', name: nameOf(opponentOf(line, userId)) }),
      sub: finished && throughHole(line) === null ? t('notDecided') : standingLine(line, userId, opts),
      side: finished ? null : [t('holeLabel', { hole: from }), t('next.finals')],
    };
  }
  // Their final or the round is over too, so there is nothing to look forward to.
  const next = result.matches.find((m) => !isSemifinal(m.id) && m.sides.includes(userId));
  if (finished || next?.status === 'decided') return { ...decidedLine(line, opts), side: null };
  const won = line.winnerUserId === userId;
  return {
    title: t(won ? 'inFinal' : 'inBronze'),
    sub: line.decision?.by === 'play' ? semifinalOutcome(line, won, t) : decidedOffCourse(line, userId, opts),
    side: [t('holeLabel', { hole: from }), t(won ? 'next.final' : 'next.bronze')],
  };
}

/** «Du vant semifinalen 2&1 på hull 8»; without the hole when it went to the last one. */
function semifinalOutcome(line: KnownMatch, won: boolean, t: MiniCupT): string {
  const text = t(won ? 'youWonSemifinal' : 'youLostSemifinal', { margin: marginOf(line, t) });
  return withHole(text, line, t);
}

function withHole(text: string, line: KnownMatch, t: MiniCupT): string {
  const hole = decidedEarlyOn(line);
  return hole === null ? text : `${text} ${t('onHole', { hole })}`;
}

/** «Du vant finalen» and «1 opp mot Tuva», once the match is decided. */
function decidedLine(
  line: KnownMatch,
  opts: MiniCupTextOptions & { userId: string },
): Pick<MiniCupHoleLine, 'title' | 'sub'> {
  const { t, nameOf, userId } = opts;
  const won = line.winnerUserId === userId;
  const values = { margin: marginOf(line, t), name: nameOf(opponentOf(line, userId)) };
  return {
    title: t(won ? 'youWonMatch' : 'youLostMatch', { match: kindOf(line.id) }),
    sub:
      line.decision?.by === 'play'
        ? withHole(t(won ? 'marginAgainst' : 'otherWon', values), line, t)
        : decidedOffCourse(line, userId, opts),
  };
}

function finalLine(
  result: MiniCupResult,
  mine: KnownMatch,
  other: KnownMatch | null,
  opts: MiniCupTextOptions & { userId: string },
): MiniCupHoleLine {
  const { t, nameOf, userId } = opts;
  const opponent = opponentOf(mine, userId);
  const side: MiniCupHoleLine['side'] = other && [
    t('otherMatch', { match: kindOf(other.id) }),
    t('versus', { a: nameOf(other.sides[0]), b: nameOf(other.sides[1]) }),
  ];
  if (mine.status === 'decided') return { ...decidedLine(mine, opts), side };
  return {
    title: t('against', { match: kindOf(mine.id), name: nameOf(opponent) }),
    sub: throughHole(mine) === null ? cameFrom(result, opponent, opts) : standingLine(mine, userId, opts),
    side,
  };
}

/** How the opponent got here, before the first hole: «Tuva vant semifinalen 3&2». */
function cameFrom(result: MiniCupResult, opponent: string, opts: MiniCupTextOptions): string {
  const semifinal = result.matches.find((m) => isSemifinal(m.id) && m.sides.includes(opponent));
  if (!isKnown(semifinal) || semifinal.status !== 'decided') return opts.t('startsNow');
  // The organiser let them through, so there is no result to tell.
  if (semifinal.decision?.by === 'organiser') return opts.t('startsNow');
  if (semifinal.decision?.by !== 'play') return decidedOffCourse(semifinal, null, opts);
  return opts.t(semifinal.winnerUserId === opponent ? 'otherWonSemifinal' : 'otherLostSemifinal', {
    name: opts.nameOf(opponent),
    margin: marginOf(semifinal, opts.t),
  });
}

/** On holes 10–18 before both semifinals are decided: which one, and what it lacks. */
function waitingLine(
  result: MiniCupResult,
  mine: KnownMatch,
  opts: MiniCupTextOptions & { userId: string },
): MiniCupHoleLine {
  const { t, nameOf, userId } = opts;
  const own = mine.status !== 'decided';
  const title = t(
    own ? 'finalsWait' : mine.winnerUserId === userId ? 'finalWaits' : 'bronzeWaits',
  );
  const open = own ? mine : result.matches.find((m) => isSemifinal(m.id) && m !== mine);
  if (!isKnown(open)) return { title, sub: t('notDecided'), side: null };
  const missing = open.match.holes.find((row) => !isPlayed(row))?.holeNumber;
  const [a, b] = open.sides.map(nameOf);
  const sub =
    missing === undefined
      ? t('notDecided')
      : own
        ? t('ownSemifinalLacks', { hole: missing })
        : t('semifinalLacks', { a, b, hole: missing });
  return { title, sub, side: null };
}

/**
 * The line under a player's name on the hole page, seen by `viewerId`: «Møter
 * deg · får 1 slag», «Likt mot Even etter hull 8», «Tapte mot deg». `null`
 * while the match of the hole is not set up.
 */
export function miniCupSeatLine(
  result: MiniCupResult,
  opts: MiniCupTextOptions & { userId: string; viewerId: string; holeNumber: number },
): string | null {
  const { t, nameOf, userId, viewerId, holeNumber } = opts;
  const here = result.matches.filter((m) => covers(m, holeNumber));
  const line = here.find((m) => m.sides.includes(userId));
  if (!isKnown(line)) return null;
  const opponent = opponentOf(line, userId);
  const against = { who: opponent === viewerId ? 'you' : 'other', name: nameOf(opponent) };

  if (line.status === 'decided') {
    return t(line.winnerUserId === userId ? 'seat.won' : 'seat.lost', against);
  }
  // The viewer's own semifinal is over, so the other one is what there is to
  // follow: it decides who they meet.
  const ownIsOver = here.some((m) => m !== line && m.status === 'decided' && m.sides.includes(viewerId));
  const through = throughHole(line);
  if (ownIsOver && isSemifinal(line.id) && through !== null) {
    const lead = leadOf(line, userId);
    const key = lead === 0 ? 'seat.level' : lead > 0 ? 'seat.up' : 'seat.down';
    return t(key, { ...against, n: Math.abs(lead), hole: through });
  }

  const named = isSemifinal(line.id) || line.sides.includes(viewerId);
  const meets = named
    ? t('seat.meets', against)
    : t('against', { match: kindOf(line.id), name: nameOf(opponent) });
  const row = line.match.holes.find((h) => h.holeNumber === holeNumber);
  const strokes = row ? (line.sides[0] === userId ? row.side1Extra : row.side2Extra) : 0;
  return strokes > 0 ? `${meets} · ${t('seat.gets', { n: strokes })}` : meets;
}

/** The Home card: «Finale mot Tuva» and «1 opp etter hull 13». */
export function miniCupHomeLine(
  result: MiniCupResult,
  opts: MiniCupTextOptions & { userId: string; holeNumber: number },
): Pick<MiniCupHoleLine, 'title' | 'sub'> | null {
  const line = miniCupHoleLine(result, opts);
  if (!line) return null;
  const mine = result.matches.find(
    (m) => covers(m, opts.holeNumber) && m.sides.includes(opts.userId),
  );
  const hole = isKnown(mine) && mine.status === 'playing' ? throughHole(mine) : null;
  if (!isKnown(mine) || hole === null) return { title: line.title, sub: line.sub };
  const lead = leadOf(mine, opts.userId);
  const key = lead === 0 ? 'levelAfter' : lead > 0 ? 'upAfter' : 'downAfter';
  return { title: line.title, sub: opts.t(key, { n: Math.abs(lead), hole }) };
}

// ---------------------------------------------------------------------------
// The board and the result
// ---------------------------------------------------------------------------

export interface MiniCupMatchRow {
  id: MiniCupMatchId;
  sides: [{ name: string; won: boolean }, { name: string; won: boolean }];
  /** «2 opp», «2&1», «Likt». `null` before the first hole. */
  result: string | null;
  why: string | null;
  /** The row as one sentence for a screen reader. */
  label: string;
}

export interface MiniCupSection {
  id: 'final' | 'bronze' | 'finals' | 'semifinals';
  title: string;
  rows: MiniCupMatchRow[];
  /** Said instead of rows while the finals are not set up. */
  note: string | null;
}

export interface MiniCupBoard {
  /**
   * «Etter hull 13», or that no hole is played yet. `null` when there are
   * strokes, but no hole every match is done with.
   */
  after: string | null;
  sections: MiniCupSection[];
}

/**
 * The board during the round. The finals go on top once they have started.
 * `anyStrokes`: whether anyone has entered a stroke, on any hole. The matches do
 * not say it: strokes on holes 10–18 belong to none before the finals are set up.
 */
export function miniCupBoard(
  result: MiniCupResult,
  opts: MiniCupTextOptions & { anyStrokes: boolean },
): MiniCupBoard {
  const { t } = opts;
  const semifinals = section('semifinals', result, isSemifinalLine, opts, liveWhy);
  const finals = result.matches.filter((m) => !isSemifinal(m.id));
  const setUp = finals.some(isKnown);
  const finalSections = setUp
    ? finals.map((m) => section(m.id === 'final' ? 'final' : 'bronze', result, (line) => line === m, opts, liveWhy))
    : [{ ...section('finals', result, () => false, opts, liveWhy), note: t('finalsNotSet') }];
  const started = finals.some((m) => isKnown(m) && throughHole(m) !== null);
  const through = boardThrough(result);
  return {
    after: through !== null ? t('afterHole', { hole: through }) : opts.anyStrokes ? null : t('noHoles'),
    sections: started ? [...finalSections, semifinals] : [semifinals, ...finalSections],
  };
}

/** The matches under the places on the finished board: the two finals, then the semifinals. */
export function miniCupResultSections(result: MiniCupResult, opts: MiniCupTextOptions): MiniCupSection[] {
  const semifinals = section('semifinals', result, isSemifinalLine, opts, finishedSemifinalWhy);
  const open = result.matches.filter((m) => isSemifinalLine(m) && m.status !== 'decided').length;
  if (open === 0) {
    return [section('finals', result, (m) => !isSemifinalLine(m), opts, finishedFinalWhy), semifinals];
  }
  const note = opts.t('finalsNeverSet', { open: open === 1 ? 'one' : 'both' });
  return [{ ...section('finals', result, () => false, opts, finishedFinalWhy), note }, semifinals];
}

/** «Finalen: 1 opp mot Tuva», under the winner's name. `null` while the final is open. */
export function miniCupFinalLine(result: MiniCupResult, { t, nameOf }: MiniCupTextOptions): string | null {
  const final = result.matches.find((m) => m.id === 'final');
  if (!isKnown(final) || final.loserUserId === null) return null;
  const name = nameOf(final.loserUserId);
  if (final.decision?.by === 'organiser') return t('finalSummaryOrganiser', { name });
  return final.decision?.by === 'play'
    ? t('finalSummary', { margin: marginOf(final, t), name })
    : t('finalSummaryLevel', { name });
}

const isSemifinalLine = (line: MiniCupMatchLine) => isSemifinal(line.id);

type Why = (line: MiniCupMatchLine, opts: MiniCupTextOptions) => string | null;

function section(
  id: MiniCupSection['id'],
  result: MiniCupResult,
  belongs: (line: MiniCupMatchLine) => boolean,
  opts: MiniCupTextOptions,
  why: Why,
): MiniCupSection {
  const holes = result.matches.find((m) =>
    id === 'semifinals' ? isSemifinalLine(m) : !isSemifinalLine(m),
  );
  const { from = 0, to = 0 } = holes ?? {};
  return {
    id,
    title: opts.t(`section.${id}`, { from, to }),
    rows: result.matches.filter(belongs).map((line) => matchRow(line, opts, why)),
    note: null,
  };
}

function matchRow(line: MiniCupMatchLine, opts: MiniCupTextOptions, why: Why): MiniCupMatchRow {
  const { t, nameOf } = opts;
  const side = (userId: string | null) => ({
    name: userId === null ? t('openSeat') : nameOf(userId),
    won: userId !== null && userId === line.winnerUserId,
  });
  const sides: MiniCupMatchRow['sides'] = [side(line.sides[0]), side(line.sides[1])];
  const reason = why(line, opts);
  // A match that never was decided says its lead in the reason, with the name.
  const result = why !== liveWhy && openLead(line) !== null ? null : resultText(line, t);
  const winner = sides.find((s) => s.won);
  const said = [
    `${t('versus', { a: sides[0].name, b: sides[1].name })}`,
    result,
    // The tie rule's sentence names the winner; these two need it said.
    (line.decision?.by === 'play' || line.decision?.by === 'organiser') && winner
      ? t('aWon', { name: winner.name })
      : null,
    reason,
  ];
  return {
    id: line.id,
    sides,
    result,
    why: reason,
    label: said
      .filter((part): part is string => part !== null)
      .map((part) => spokenText(part.replace(/\.$/, '')))
      .join('. '),
  };
}

function resultText(line: MiniCupMatchLine, t: MiniCupT): string | null {
  if (!isKnown(line) || throughHole(line) === null) return null;
  if (line.status === 'decided') return marginOf(line, t) || null;
  const lead = Math.abs(line.match.holesUp);
  return lead === 0 ? t('level') : t('up', { n: lead });
}

/** Who is up in a match that is not decided, and by how much. `null` when it is level or has not started. */
function openLead(line: MiniCupMatchLine): { userId: string; n: number } | null {
  if (!isKnown(line) || line.status === 'decided' || line.match.holesUp === 0) return null;
  const { holesUp } = line.match;
  return { userId: line.sides[holesUp > 0 ? 0 : 1], n: Math.abs(holesUp) };
}

/** Who leads and after which hole; on a decided match only what decided it off the course. */
function liveWhy(line: MiniCupMatchLine, { t, nameOf }: MiniCupTextOptions): string | null {
  if (!isKnown(line)) return null;
  if (line.status === 'decided') return offCourseWhy(line, { t, nameOf });
  const hole = throughHole(line);
  if (hole === null) return t('startsOn', { hole: line.from });
  const lead = openLead(line);
  return lead === null ? t('afterHole', { hole }) : t('leadsAfter', { name: nameOf(lead.userId), hole });
}

/** «Tuva gikk videre på sist vunnet hull, hull 8.», or that the organiser decided. `null` when the match was won on the course. */
function offCourseWhy(line: MiniCupMatchLine, { t, nameOf }: MiniCupTextOptions): string | null {
  const { decision, winnerUserId, sides } = line;
  if (!decision || decision.by === 'play' || winnerUserId === null) return null;
  if (decision.by === 'organiser') return t('byOrganiser');
  const values: Record<string, string | number> = {
    name: nameOf(winnerUserId),
    match: isSemifinal(line.id) ? 'semifinal' : 'other',
  };
  if (decision.by === 'last_hole_won') values.hole = decision.holeNumber;
  if (decision.by === 'fewest_strokes') {
    const [first, second] = decision.strokes;
    [values.a, values.b] = sides[0] === winnerUserId ? [first, second] : [second, first];
  }
  return t(`tie.${decision.by}`, values);
}

/** «Finale» or «Bronsefinale», and what decided it off the course. */
function finishedFinalWhy(line: MiniCupMatchLine, opts: MiniCupTextOptions): string {
  const name = opts.t('matchName', { match: kindOf(line.id) });
  const rest = finishedSemifinalWhy(line, opts);
  return rest === null ? name : `${name}. ${rest}`;
}

/** What decided it off the course, or «Kari 1 opp · Ikke avgjort» when the round stopped before the match was decided. */
function finishedSemifinalWhy(line: MiniCupMatchLine, opts: MiniCupTextOptions): string | null {
  const { t, nameOf } = opts;
  if (line.status === 'decided') return offCourseWhy(line, opts);
  const lead = openLead(line);
  return lead === null ? t('notDecided') : `${nameOf(lead.userId)} ${t('up', { n: lead.n })} · ${t('notDecided')}`;
}

/** The highest hole every match on it is done with: played, or over before it. */
function boardThrough({ matches }: MiniCupResult): number | null {
  const last = Math.max(0, ...matches.map((m) => m.to));
  const has = (line: MiniCupMatchLine, hole: number) =>
    isKnown(line) && line.match.holes.some((row) => row.holeNumber === hole && isPlayed(row));
  for (let hole = last; hole > 0; hole -= 1) {
    const here = matches.filter((m) => covers(m, hole));
    if (here.some((m) => has(m, hole)) && here.every((m) => has(m, hole) || m.status === 'decided')) {
      return hole;
    }
  }
  return null;
}
