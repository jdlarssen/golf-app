// The words for a minicup (#3199): the line on the hole page, the rows under
// it, the Home card, the matches on the board and the result. One home for web
// and app, so the two never word a match differently.
//
// A ball in a knockout for eight or sixteen has the same sentences. What a match
// is called there depends on which ball it is, and `knockoutMatchName` says it.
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
import { knockoutMatchName, knockoutPlace, matchAfterRound1 } from '@/lib/knockout/bracket';
import { ballLabel } from '@/lib/knockout/roundPlan';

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

/** A match on the first nine that leads to one on holes 10–18. In a minicup for four: a semifinal. */
const isFirstNine = (id: MiniCupMatchId) => id === 'sf1' || id === 'sf2';

/** The values of the sentences that name a match: «semifinal», or «for_place» and which place. */
function named({ bracket }: MiniCupResult, id: MiniCupMatchId): { match: string; place: number } {
  const match = knockoutMatchName(bracket, id);
  return { match: match?.name ?? 'final', place: match?.name === 'for_place' ? match.place : 0 };
}

/** The match a ball ends with is the final, and the one beside it the bronze final. */
const hasFinals = ({ bracket }: MiniCupResult) => !bracket || (bracket.round === 2 && bracket.ball === 1);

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
export function decidedEarlyOn({ match }: Pick<KnownMatch, 'match'>): number | null {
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
  /** To the right, one line or two: «Hull 10:» «finaler», «Bronse:» «Aksel mot Even», or «Hull 1–18». */
  side: [string] | [string, string] | null;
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
  const first = result.matches.find((m) => isFirstNine(m.id) && m.sides.includes(userId));
  if (isKnown(first) && covers(first, holeNumber)) return firstNineLine(result, first, opts);

  const here = result.matches.filter((m) => covers(m, holeNumber));
  const mine = here.find((m) => m.sides.includes(userId));
  if (isKnown(mine)) {
    const other = here.find((m) => m !== mine);
    return finalLine(result, mine, isKnown(other) ? other : null, opts);
  }
  return here.length > 0 && !finished && isKnown(first) ? waitingLine(result, first, opts) : null;
}

function standingLine(line: KnownMatch, userId: string, { t, nameOf }: MiniCupTextOptions): string {
  const hole = throughHole(line);
  if (hole === null) return t('startsNow');
  const lead = leadOf(line, userId);
  if (lead === 0) return t('levelAfter', { hole });
  if (lead > 0) return t('youLead', { n: lead, hole });
  return t('otherLeads', { name: nameOf(opponentOf(line, userId)), n: -lead, hole });
}

/** «Semifinale mot Aksel», and «Kamp om 5. plass mot Geir» for a match about one place. */
function titleOf(result: MiniCupResult, line: KnownMatch, name: string, t: MiniCupT): string {
  const values = { ...named(result, line.id), name };
  return t(values.match === 'for_place' ? 'forPlaceAgainst' : 'against', values);
}

function firstNineLine(
  result: MiniCupResult,
  line: KnownMatch,
  opts: MiniCupTextOptions & { userId: string; finished?: boolean },
): MiniCupHoleLine {
  const { t, nameOf, userId, finished = false } = opts;
  const from = line.to + 1;
  if (line.status !== 'decided') {
    return {
      title: titleOf(result, line, nameOf(opponentOf(line, userId)), t),
      sub: finished && throughHole(line) === null ? t('notDecided') : standingLine(line, userId, opts),
      side: finished
        ? null
        : [t('holeLabel', { hole: from }), t(hasFinals(result) ? 'next.finals' : 'next.match')],
    };
  }
  // The match after it or the round is over too, so there is nothing to look forward to.
  const next = result.matches.find((m) => !isFirstNine(m.id) && m.sides.includes(userId));
  if (finished || next?.status === 'decided') return { ...decidedLine(result, line, opts), side: null };
  const won = line.winnerUserId === userId;
  const then = named(result, won ? 'final' : 'bronze');
  return {
    title: t('youPlayNext', then),
    sub:
      line.decision?.by === 'play'
        ? withHole(t(won ? 'youWonBy' : 'youLostBy', { ...named(result, line.id), margin: marginOf(line, t) }), line, t)
        : decidedOffCourse(line, userId, opts),
    side: [t('holeLabel', { hole: from }), t('next.named', then)],
  };
}

/** «… på hull 8»; without the hole when the match went to the last one. */
function withHole(text: string, line: KnownMatch, t: MiniCupT): string {
  const hole = decidedEarlyOn(line);
  return hole === null ? text : `${text} ${t('onHole', { hole })}`;
}

/** «Du vant finalen» and «1 opp mot Tuva», once the match is decided. */
function decidedLine(
  result: MiniCupResult,
  line: KnownMatch,
  opts: MiniCupTextOptions & { userId: string },
): Pick<MiniCupHoleLine, 'title' | 'sub'> {
  const { t, nameOf, userId } = opts;
  const won = line.winnerUserId === userId;
  const values = { margin: marginOf(line, t), name: nameOf(opponentOf(line, userId)) };
  return {
    title: t(won ? 'youWonMatch' : 'youLostMatch', named(result, line.id)),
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
  // In a knockout for eight or sixteen the matches differ in length, so the line says it.
  const side: MiniCupHoleLine['side'] = result.bracket
    ? [t('holes', { from: mine.from, to: mine.to })]
    : other && [
        t('otherMatch', { match: other.id }),
        t('versus', { a: nameOf(other.sides[0]), b: nameOf(other.sides[1]) }),
      ];
  if (mine.status === 'decided') return { ...decidedLine(result, mine, opts), side };
  return {
    title: titleOf(result, mine, nameOf(opponent), t),
    sub: throughHole(mine) === null ? cameFrom(result, opponent, opts) : standingLine(mine, userId, opts),
    side,
  };
}

/** How the opponent got here, before the first hole: «Tuva vant semifinalen 3&2». */
function cameFrom(
  result: MiniCupResult,
  opponent: string,
  opts: MiniCupTextOptions & { finished?: boolean },
): string {
  const first = result.matches.find((m) => isFirstNine(m.id) && m.sides.includes(opponent));
  // A ball without a match before this one, or the organiser let them through: there is no result to tell.
  if (!isKnown(first) || first.status !== 'decided' || first.decision?.by === 'organiser') {
    return opts.t(opts.finished ? 'notDecided' : 'startsNow');
  }
  if (first.decision?.by !== 'play') return decidedOffCourse(first, null, opts);
  return opts.t(first.winnerUserId === opponent ? 'otherWonBy' : 'otherLostBy', {
    ...named(result, first.id),
    name: opts.nameOf(opponent),
    margin: marginOf(first, opts.t),
  });
}

/** On holes 10–18 before both matches on the first nine are decided: which one, and what it lacks. */
function waitingLine(
  result: MiniCupResult,
  mine: KnownMatch,
  opts: MiniCupTextOptions & { userId: string },
): MiniCupHoleLine {
  const { t, nameOf, userId } = opts;
  const own = mine.status !== 'decided';
  const title = own
    ? t(hasFinals(result) ? 'finalsWait' : 'nextMatchWaits')
    : t('matchWaits', named(result, mine.winnerUserId === userId ? 'final' : 'bronze'));
  const open = own ? mine : result.matches.find((m) => isFirstNine(m.id) && m !== mine);
  if (!isKnown(open)) return { title, sub: t('notDecided'), side: null };
  const missing = open.match.holes.find((row) => !isPlayed(row))?.holeNumber;
  const [a, b] = open.sides.map(nameOf);
  const sub =
    missing === undefined
      ? t('notDecided')
      : own
        ? t('ownMatchLacks', { ...named(result, open.id), hole: missing })
        : t('matchLacks', { ...named(result, open.id), a, b, hole: missing });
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
  // The viewer's own match on the first nine is over, so the other one is what
  // there is to follow: it decides who they meet.
  const ownIsOver = here.some((m) => m !== line && m.status === 'decided' && m.sides.includes(viewerId));
  const through = throughHole(line);
  if (ownIsOver && isFirstNine(line.id) && through !== null) {
    const lead = leadOf(line, userId);
    const key = lead === 0 ? 'seat.level' : lead > 0 ? 'seat.up' : 'seat.down';
    return t(key, { ...against, n: Math.abs(lead), hole: through });
  }

  // On the first nine both matches have the same name, so it says nothing here.
  const plain = isFirstNine(line.id) || line.sides.includes(viewerId);
  const meets = plain
    ? t('seat.meets', against)
    : t('against', { ...named(result, line.id), name: nameOf(opponent) });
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
  /** Said instead of rows while the matches are not set up. */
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
  const first = result.matches.filter(isFirstNineLine);
  const last = result.matches.filter((m) => !isFirstNineLine(m));
  const through = boardThrough(result);
  const after = through !== null ? t('afterHole', { hole: through }) : opts.anyStrokes ? null : t('noHoles');
  // Two matches over all the holes stand in one part, each with its name.
  if (first.length === 0) {
    return { after, sections: last.length > 0 ? [section('finals', result, last, opts, namedLiveWhy)] : [] };
  }

  const firstNine = section('semifinals', result, first, opts, liveWhy);
  const lastNine = last.some(isKnown)
    ? last.map((m) => section(m.id === 'final' ? 'final' : 'bronze', result, [m], opts, liveWhy))
    : [
        {
          ...section('finals', result, [], opts, liveWhy),
          note: hasFinals(result) ? t('finalsNotSet') : t('matchesNotSet', named(result, first[0]!.id)),
        },
      ];
  const started = last.some((m) => isKnown(m) && throughHole(m) !== null);
  return { after, sections: started ? [...lastNine, firstNine] : [firstNine, ...lastNine] };
}

/** The matches under the places on the finished board: the last two, then those on the first nine. */
export function miniCupResultSections(result: MiniCupResult, opts: MiniCupTextOptions): MiniCupSection[] {
  const first = result.matches.filter(isFirstNineLine);
  const last = result.matches.filter((m) => !isFirstNineLine(m));
  const open = first.filter((m) => m.status !== 'decided').length;
  const lastNine = section('finals', result, open === 0 ? last : [], opts, namedFinishedWhy);
  if (first.length === 0) return [lastNine];
  const firstNine = section('semifinals', result, first, opts, finishedWhy);
  if (open === 0) return [lastNine, firstNine];
  const note = opts.t(hasFinals(result) ? 'finalsNeverSet' : 'matchesNeverSet', {
    ...named(result, first[0]!.id),
    open: open === 1 ? 'one' : 'both',
  });
  return [{ ...lastNine, note }, firstNine];
}

/**
 * The line under the winner's name: «Finalen: 1 opp mot Tuva», or «Bo er nr. 2 i
 * ball A» in round 1 of a knockout. `null` while the match is open.
 */
export function miniCupFinalLine(result: MiniCupResult, { t, nameOf }: MiniCupTextOptions): string | null {
  const final = result.matches.find((m) => m.id === 'final');
  if (!isKnown(final) || final.loserUserId === null) return null;
  const name = nameOf(final.loserUserId);
  const { bracket } = result;
  if (bracket?.round === 1) return t('secondInBall', { name, ball: ballLabel(1, bracket.ball) });
  const values = { ...named(result, final.id), name };
  if (final.decision?.by === 'organiser') return t('finalSummaryOrganiser', values);
  return final.decision?.by === 'play'
    ? t('finalSummary', { ...values, margin: marginOf(final, t) })
    : t('finalSummaryLevel', values);
}

export interface MiniCupHero {
  /** The one the sentence is about: number 1 in the ball. */
  userId: string;
  /** «Selma vant» «sluttspillet», «Anna er» «i finalen» or «Cato fikk» «5. plass». */
  lines: [string, string];
  /** They won the whole knockout. Only then is the second line gold. */
  wonAll: boolean;
  /** `miniCupFinalLine`. */
  sub: string | null;
}

/** The top of a finished ball. `null` when the match that decides it has no winner. */
export function miniCupHero(result: MiniCupResult, opts: MiniCupTextOptions): MiniCupHero | null {
  const userId = result.players.find((p) => p.rank === 1)?.userId;
  if (userId === undefined) return null;
  const { bracket } = result;
  const wonAll = hasFinals(result);
  const values = { name: opts.nameOf(userId), place: bracket ? (knockoutPlace(bracket, 1) ?? 0) : 1 };
  const said = wonAll
    ? opts.t('hero.won', values)
    : bracket?.round === 1
      ? opts.t('hero.next', { ...values, match: matchAfterRound1(bracket.size) })
      : opts.t('hero.place', values);
  const [first, second] = said.split('\n') as [string, string];
  return { userId, lines: [first, second], wonAll, sub: miniCupFinalLine(result, opts) };
}

export interface MiniCupPlaces {
  /** The headings: «Plass» and «Spiller», or «Nr.» and «Spiller i ball A» in round 1 of a knockout. */
  place: string;
  player: string;
  /** `place` is the one in the whole knockout, and in round 1 the order in the ball. `null`: not decided. */
  rows: { userId: string; place: number | null; isChampion: boolean }[];
}

/** The four rows on the dark board, best first. */
export function miniCupPlaces(result: MiniCupResult, t: MiniCupT): MiniCupPlaces {
  const { bracket, players } = result;
  const inBall = bracket?.round === 1;
  return {
    place: t(inBall ? 'orderInBall' : 'place'),
    player: inBall ? t('playerInBall', { ball: ballLabel(1, bracket.ball) }) : t('player'),
    rows: players.map(({ userId, rank }) => ({
      userId,
      place: !bracket || inBall ? rank : knockoutPlace(bracket, rank),
      isChampion: rank === 1 && hasFinals(result),
    })),
  };
}

const isFirstNineLine = (line: MiniCupMatchLine) => isFirstNine(line.id);

type WhyOptions = MiniCupTextOptions & { result: MiniCupResult };
type Why = (line: MiniCupMatchLine, opts: WhyOptions) => string | null;

function section(
  id: MiniCupSection['id'],
  result: MiniCupResult,
  lines: MiniCupMatchLine[],
  opts: MiniCupTextOptions,
  why: Why,
): MiniCupSection {
  const model = result.matches.find((m) => (id === 'semifinals') === isFirstNineLine(m));
  const { from = 0, to = 0 } = model ?? {};
  const values = { ...named(result, id === 'final' || id === 'bronze' ? id : (model?.id ?? 'final')), from, to };
  return {
    id,
    title: opts.t(sectionTitle(id, result), values),
    rows: lines.map((line) => matchRow(line, { ...opts, result }, why)),
    note: null,
  };
}

/** «Finale · hull 10–18» for one match, «Kvartfinaler · hull 1–9» for two alike, «Hull 1–18» for two that differ. */
function sectionTitle(id: MiniCupSection['id'], result: MiniCupResult): string {
  if (id === 'semifinals') return 'section.first';
  if (id !== 'finals') return 'section.match';
  return hasFinals(result) && result.matches.some(isFirstNineLine) ? 'section.finals' : 'holes';
}

function matchRow(line: MiniCupMatchLine, opts: WhyOptions, why: Why): MiniCupMatchRow {
  const { t, nameOf } = opts;
  const side = (userId: string | null) => ({
    name: userId === null ? t('openSeat') : nameOf(userId),
    won: userId !== null && userId === line.winnerUserId,
  });
  const sides: MiniCupMatchRow['sides'] = [side(line.sides[0]), side(line.sides[1])];
  const reason = why(line, opts);
  // A match that never was decided says its lead in the reason, with the name.
  const live = why === liveWhy || why === namedLiveWhy;
  const result = !live && openLead(line) !== null ? null : resultText(line, t);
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
function liveWhy(line: MiniCupMatchLine, opts: WhyOptions): string | null {
  return liveStanding(line, opts, { start: 'startsOn', after: 'afterHole' });
}

/** «Finale · Anna leder etter hull 13»: the live line after the name of the match. */
function namedLiveWhy(line: MiniCupMatchLine, opts: WhyOptions): string {
  return withName(line, liveStanding(line, opts, { start: 'rowStart', after: 'rowAfter' }), opts);
}

function liveStanding(
  line: MiniCupMatchLine,
  opts: WhyOptions,
  keys: { start: string; after: string },
): string | null {
  const { t, nameOf } = opts;
  if (!isKnown(line)) return null;
  if (line.status === 'decided') return offCourseWhy(line, opts);
  const hole = throughHole(line);
  if (hole === null) return t(keys.start, { hole: line.from });
  const lead = openLead(line);
  return lead === null ? t(keys.after, { hole }) : t('leadsAfter', { name: nameOf(lead.userId), hole });
}

/** A whole sentence after the name gets a full stop before it, anything else a middle dot. */
function withName(line: MiniCupMatchLine, rest: string | null, { t, result }: WhyOptions): string {
  const name = t('matchName', named(result, line.id));
  if (rest === null) return name;
  return !result.bracket || rest.endsWith('.') ? `${name}. ${rest}` : `${name} · ${rest}`;
}

const offCourseWhy = (line: MiniCupMatchLine, { result, ...opts }: WhyOptions): string | null =>
  offCourseText(line, named(result, line.id).match, opts);

/**
 * «Tuva gikk videre på sist vunnet hull, hull 8.», or that the organiser decided.
 * `null` when the match was won on the course. `match` is what the match is called.
 */
export function offCourseText(
  { decision, winnerUserId, sides }: Pick<MiniCupMatchLine, 'decision' | 'winnerUserId' | 'sides'>,
  match: string,
  { t, nameOf }: MiniCupTextOptions,
): string | null {
  if (!decision || decision.by === 'play' || winnerUserId === null) return null;
  if (decision.by === 'organiser') return t('byOrganiser');
  const values: Record<string, string | number> = {
    name: nameOf(winnerUserId),
    // «gikk videre» from a match that leads to the final, «vant» from the others.
    match: ['round_of_16', 'quarter_final', 'semifinal'].includes(match) ? 'semifinal' : 'other',
  };
  if (decision.by === 'last_hole_won') values.hole = decision.holeNumber;
  if (decision.by === 'fewest_strokes') {
    const [first, second] = decision.strokes;
    [values.a, values.b] = sides[0] === winnerUserId ? [first, second] : [second, first];
  }
  return t(`tie.${decision.by}`, values);
}

/** «Finale» or «Om 5. plass», and what decided it off the course. */
const namedFinishedWhy = (line: MiniCupMatchLine, opts: WhyOptions): string =>
  withName(line, finishedWhy(line, opts), opts);

/** What decided it off the course, or «Kari 1 opp · Ikke avgjort» when the round stopped before the match was decided. */
function finishedWhy(line: MiniCupMatchLine, opts: WhyOptions): string | null {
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
