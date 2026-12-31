// #3174 (tegning 7): matchene i en bygget cuprunde slik cup-rommet viser dem.
// Serveren har regnet stillingen (`lib/cup/cupLive.ts`); her velges ordene og
// rekkefølgen. Ren funksjon, ingen React.
import type { AppCupLiveGroup, AppCupLiveMatch, AppCupMatch, AppCupView } from '../../../../lib/cup/appCupView';
import { CUP_TEXT, cupPoints, matchStatusLabel } from './cupCopy';
import { formatNameList } from './display';
import { afterHoleLine, decidedMargin, pointsText, ROUND_MATCH_TEXT } from './roundMatchesCopy';

/** Flere matcher enn dette i cupen: én linje per gruppe i stedet for ett kort per match. */
export const MANY_CUP_MATCHES = 12;
/** Så mange avgjorte matcher står åpent i en gruppe før «Vis alle». */
const LATEST_FINISHED = 3;

export interface LiveRow {
  match: AppCupMatch;
  live: AppCupLiveMatch;
  /** «Best ball · hull 10–18». */
  what: string;
  sub: string;
  /** «Furu 1 opp», «1–0», «Likt», «Ikke startet». */
  right: string;
  /** `right` er poengene, ikke stillingen. */
  decided: boolean;
}

const WITHDRAWN: ReadonlySet<AppCupMatch['status']> = new Set(['decidedHalved', 'decidedWalkover', 'playOnPending']);

function liveRow(match: AppCupMatch, live: AppCupLiveMatch, view: AppCupView): LiveRow {
  const { standing, points } = live;
  const teamName = (side: 1 | 2) => (side === 1 ? view.team1Name : view.team2Name);
  const group = view.live!.groups[live.group]!;
  const worth = pointsText(live.winPoints);
  const row = { match, live, what: `${live.type} · ${live.holes}` };

  if (points) {
    const how = WITHDRAWN.has(match.status)
      ? matchStatusLabel(match)
      : standing?.state !== 'decided'
        ? null
        : standing.winnerSide === 'tied'
          ? ROUND_MATCH_TEXT.halved
          : `${decidedMargin(standing)} til ${teamName(standing.winnerSide)}`;
    return {
      ...row,
      sub: [how, worth].filter(Boolean).join(' · '),
      right: `${cupPoints(points.team1)}–${cupPoints(points.team2)}`,
      decided: true,
    };
  }
  if (standing?.state === 'ongoing' && match.status !== 'ended') {
    const { lead, unit } = standing;
    const n = Math.abs(lead);
    return {
      ...row,
      sub: afterHoleLine(live.standingNow ? null : group.through, live.winPoints),
      right:
        lead === 0
          ? ROUND_MATCH_TEXT.level
          : `${teamName(lead > 0 ? 1 : 2)} ${unit === 'strokes' ? `${n} slag foran` : `${n} opp`}`,
      decided: false,
    };
  }
  return {
    ...row,
    sub: worth,
    // Runden er i gang, men ikke hullene matchen teller.
    right:
      standing?.state === 'not_started' && match.status !== 'ended' ? CUP_TEXT.matchDraft : matchStatusLabel(match),
    decided: false,
  };
}

const ongoing = (row: LiveRow) => row.live.standing?.state === 'ongoing' && !row.decided && row.match.status !== 'ended';

export interface LiveGroup {
  group: AppCupLiveGroup;
  /** «Selma, Aksel, Tuva og Even · hull 12», eller «· pågår» når det ikke finnes ett hull å vise og ikke alle har levert. */
  sub: string;
  /** «10–8», eller `null` når poengene ikke vises ennå. */
  score: string | null;
  rows: LiveRow[];
  /** Hvor mange av `rows` som står åpent før «Vis alle». */
  shown: number;
}

export interface CupLiveModel {
  many: boolean;
  mine: LiveRow[];
  rest: LiveRow[];
  groups: LiveGroup[];
  /** Matcher som ikke hører til en bygget runde. De vises som før. */
  others: AppCupMatch[];
  /** Mine rundekort, for «Matchene dine» når det er mange matcher. */
  myCards: { gameId: string; label: string; count: number; ongoing: number }[];
}

export function cupLiveModel(view: AppCupView): CupLiveModel | null {
  const live = view.live;
  if (!live) return null;
  const rows = view.matches.flatMap((match) => {
    const entry = live.matches[match.gameId];
    return entry ? [liveRow(match, entry, view)] : [];
  });
  // Pågående først, så de avgjorte med den siste øverst, så de som ikke har startet.
  // Hele runden står over et kortere strekk som går samtidig, som på spillets side.
  const rank = (row: LiveRow) => (ongoing(row) ? 0 : row.decided ? 1 : 2);
  rows.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 1
        ? b.live.lastHole - a.live.lastHole
        : a.live.firstHole - b.live.firstHole || b.live.lastHole - a.live.lastHole),
  );
  const groups = live.groups.map((group, index): LiveGroup => {
    const own = rows.filter((row) => row.live.group === index);
    const open = own.filter(ongoing).length + Math.min(LATEST_FINISHED, own.filter((row) => row.decided).length);
    return {
      group,
      sub: [
        formatNameList(group.names),
        group.through !== null
          ? `hull ${group.through}`
          : own.some((row) => ongoing(row) && row.match.status !== 'scorecardsSubmitted')
            ? CUP_TEXT.matchInProgress.toLowerCase()
            : null,
      ]
        .filter(Boolean)
        .join(' · '),
      score: group.points ? `${cupPoints(group.points.team1)}–${cupPoints(group.points.team2)}` : null,
      rows: own,
      shown: open === 0 ? own.length : open,
    };
  });
  return {
    many: view.matches.length > MANY_CUP_MATCHES,
    mine: rows.filter((row) => row.match.mine),
    rest: rows.filter((row) => !row.match.mine),
    groups,
    others: view.matches.filter((match) => !live.matches[match.gameId]),
    myCards: groups
      .filter(({ group }) => group.mine)
      .map(({ group, rows: own }) => {
        const mine = own.filter((row) => row.match.mine);
        return { gameId: group.gameId, label: group.label, count: mine.length, ongoing: mine.filter(ongoing).length };
      }),
  };
}

export function matchCount(n: number): string {
  return `${n} ${n === 1 ? 'match' : 'matcher'}`;
}

/** «17 matcher, 4 pågår nå». */
export function myCardLine(card: { count: number; ongoing: number }): string {
  return card.ongoing > 0 ? `${matchCount(card.count)}, ${card.ongoing} pågår nå` : matchCount(card.count);
}

export function showAll(n: number): string {
  return `Vis alle ${matchCount(n)}`;
}

/**
 * «Først til 4,5 av 8 poeng vinner». Målet er halve potten + 0,5
 * (`derivePointsToWin`), så potten er gitt av målet.
 */
export function pointsHeaderWithTotal(pointsToWin: number): string {
  return `Først til ${cupPoints(pointsToWin)} av ${cupPoints(pointsToWin * 2 - 1)} poeng vinner`;
}
