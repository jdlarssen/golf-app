// #3174: tekstene i oppsettet av en cuprunde: malvalget, oppsettet, ett spill og
// «Hvem mot hvem». Ordlyden er tegningenes, med rettelsene i kontrakten.
import type { HoleRange } from '../../../../lib/scoring/holeSegment';
import { isFullRound } from '../../../../lib/scoring/holeSegment';
import type { DraftGame, DraftKind, RoundInterval } from '../../../../lib/cup/roundDraft';
import { matchesPerPart } from '../../../../lib/cup/roundDraft';
import { generateFailureText } from './cupGenerateCopy';
import { cupPoints } from './cupCopy';
import { SETUP_APP_TEXT } from './cupSetupCopy';
import { formatNameList, wallParts } from './display';
import { formatMessage } from './kavalkadeCopy';
import { ownEntry } from './ownEntry';

export const ROUND_TEXT = {
  door: 'Sett opp matchene',
  templateTitle: 'Hva skal dere spille?',
  templateSub: 'Du kan endre alt fram til runden starter.',
  buildOwn: 'Bygg selv',
  buildOwnDescription: 'Velg hull, matcher og poeng selv.',
  templateTotals: '{matches} · {points} per gruppe',
  next: 'Fortsett',

  setupTitle: 'Oppsettet for runden',
  addGame: 'Legg til spill',
  empty: 'Runden har ingen matcher ennå.',
  wholeRound: 'Hele runden',
  perMatch: '{points} per match',
  pairing: 'Hvem mot hvem',
  groupsReady: 'Appen har satt opp {groups}',
  awards: 'Sidepoeng',
  awardsNone: 'Ingen lagt til',
  awardsCount: '{count} lagt til',
  totals: '{matches} og {points} for hver gruppe.',
  create: 'Lag matchene',
  creating: 'Lager matchene …',
  save: 'Lagre oppsettet',
  saving: 'Lagrer …',
  overCap:
    'Oppsettet gir {total} matcher til sammen. En personlig cup tar maks {cap}. Fjern noen matcher, eller lag en klubb-cup.',
  noGroups: 'Runden trenger minst to spillere på hvert lag. Lagene setter du under «Spillere».',
  openPlayers: 'Åpne spillerne',
  left: '{names} er ikke med i en gruppe. Hver gruppe har to spillere fra hvert lag.',
  noTeam: '{names} har ikke lag ennå. Lag setter du under «Spillere».',

  ownBall: 'Egen ball',
  teamBall: 'Lagball',
  teamBallLater: 'Foursomes og greensome kan ikke settes opp her ennå.',

  whenNew: 'Når starter en ny match?',
  ownHoles: 'Velg hull selv',
  pickHoles: 'Trykk på første og siste hull i matchen',
  pickLast: 'Trykk på det siste hullet. Gjelder matchen bare ett hull, trykker du på det igjen.',
  holeTaken: 'Hull {hole} har allerede en match i dette spillet. Legg til et nytt spill hvis matchene skal gå samtidig.',
  noHoles: 'Velg hull til minst én match.',
  removeHoles: 'Fjern {holes}',
  opponents: 'Motstandere',
  opponentsNew: 'Nye på hver del',
  opponentsSame: 'De samme hele runden',
  partCount: '{perPart} på hver del, {total} for hver gruppe.',
  onePart: '{total} for hver gruppe.',
  scoring: 'Hva avgjør matchen?',
  scoringHoles: 'Flest hull',
  scoringHolesHint: 'Beste netto på laget vinner hullet.',
  scoringStrokes: 'Færrest slag',
  scoringStrokesHint: 'Beste netto på hvert hull legges sammen.',
  pointsPerMatch: 'Poeng per match',
  pointsWin: 'Poeng for seier',
  pointsTie: 'Poeng til hvert lag ved likt',
  tieLine: 'Ved likt får hvert lag {points} poeng.',
  morePoints: 'Flere valg for poeng',
  samePoints: 'Samme poeng på alle delene',
  allowance: 'Andel av handicapet',
  saveGame: 'Lagre',
  removeGame: 'Fjern spillet',
  less: 'Mindre',
  more: 'Mer',

  pairingBody: 'Appen har satt opp matchene. Trykk «Bytt» for å bytte motstandere.',
  pairingBodyTeams: 'Appen har satt opp gruppene.',
  group: 'Gruppe {n}',
  swap: 'Bytt',
  swapLabel: 'Bytt motstandere på {holes}',
  allHoles: 'på alle hullene',
  teamsInGroup: 'Lagene',
  mot: 'mot',
  done: 'Ferdig',
  movePlayer: 'Flytt en spiller til en annen gruppe',
  moveWho: 'Hvem skal flyttes?',
  moveWith: 'Hvem skal {name} bytte plass med?',
  notInGroup: 'Ikke i en gruppe',

  discardTitle: 'Vil du forkaste endringene?',
  discardBody: 'Endringene er ikke lagret.',
  keepEditing: 'Fortsett oppsettet',
  discard: 'Forkast endringene',

  started: 'Runden har startet, så oppsettet kan ikke endres.',
  changed: 'Cupen har allerede en runde. Se gjennom matchene under.',
} as const;

/** Spillene i «Legg til spill», i tegningens rekkefølge. */
export const KIND_TEXT: Record<DraftKind, { name: string; short: string; long: string; add: string }> = {
  singles: {
    name: 'Singler',
    short: 'Én mot én',
    long: 'Én mot én, hver spiller med egen ball',
    add: 'Legg til singler',
  },
  bestBall: {
    name: 'Best ball',
    short: 'To mot to, beste score på laget teller',
    long: 'To mot to, beste score på laget teller',
    add: 'Legg til best ball',
  },
};

export const TEAM_BALL_KINDS = [
  { id: 'foursomes', name: 'Foursomes', short: 'To deler én ball og slår annethvert slag' },
  { id: 'greensome', name: 'Greensome', short: 'Begge slår ut, laget velger den beste ballen' },
] as const;

export const INTERVAL_TEXT: Record<RoundInterval, string> = {
  18: ROUND_TEXT.wholeRound,
  9: 'Hvert 9. hull',
  6: 'Hvert 6. hull',
  3: 'Hvert 3. hull',
};

/** «Appen har satt opp alle 3 gruppene». */
export function groupsReadyLine(count: number): string {
  const groups = count === 1 ? 'gruppa' : count === 2 ? 'begge gruppene' : `alle ${count} gruppene`;
  return formatMessage(ROUND_TEXT.groupsReady, { groups });
}

export const groupCount = (count: number) => `${count} ${count === 1 ? 'gruppe' : 'grupper'}`;
export const matchCount = (count: number) => `${count} ${count === 1 ? 'match' : 'matcher'}`;
export const pointCount = (points: number) => `${cupPoints(points)} poeng`;

/** «4–6» eller «5». */
export const rangeText = ({ from, to }: HoleRange) => (from === to ? `${from}` : `${from}–${to}`);
/** «Hull 4–6», også for alle 18. */
export const holesLabel = (holes: HoleRange) => `Hull ${rangeText(holes)}`;

/** Linjene i en blokk: «2 matcher» og «1 poeng per match». */
export function partLines(kind: DraftKind, winPoints: number): { matches: string; points: string } {
  const count = matchesPerPart(kind);
  const points = pointCount(winPoints);
  return {
    matches: matchCount(count),
    points: count === 1 ? points : formatMessage(ROUND_TEXT.perMatch, { points }),
  };
}

export function gameCountLine(game: DraftGame): string {
  const perPart = matchCount(matchesPerPart(game.kind));
  const total = matchCount(matchesPerPart(game.kind) * game.parts.length);
  return game.parts.length > 1
    ? formatMessage(ROUND_TEXT.partCount, { perPart, total })
    : formatMessage(ROUND_TEXT.onePart, { total });
}

/** «på alle hullene», eller «på hull 1–6 og 13–18». */
export function coverageText(ranges: readonly HoleRange[]): string {
  const merged: HoleRange[] = [];
  for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && range.from <= last.to + 1) merged[merged.length - 1] = { from: last.from, to: Math.max(last.to, range.to) };
    else merged.push(range);
  }
  if (merged.length === 1 && isFullRound(merged[0])) return ROUND_TEXT.allHoles;
  return `på hull ${formatNameList(merged.map(rangeText))}`;
}

const WEEKDAYS = ['Søndag', 'Mandag', 'Tirsdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lørdag'] as const;
const MONTHS = [
  'januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember',
] as const;

/** «Lørdag 8. mai · Bjørkli · 3 grupper». Uten starttid faller dagen bort. */
export function roundSubtitle(teeOffAt: string | null, courseName: string, groups: number): string {
  const parts = [courseName, groupCount(groups)];
  if (teeOffAt) {
    const { weekday, day, month } = wallParts(new Date(teeOffAt));
    parts.unshift(`${WEEKDAYS[weekday]} ${day}. ${MONTHS[month]}`);
  }
  return parts.join(' · ');
}

const ROUND_FAILURES: Record<string, string> = {
  round_started: ROUND_TEXT.started,
  not_members: 'Spillerne i cupen er endret. Se gjennom gruppene, og prøv igjen.',
  team_ball_not_ready: ROUND_TEXT.teamBallLater,
  offline: SETUP_APP_TEXT.needsNet,
  network: 'Nettet forsvant før vi fikk svar. Prøv igjen, du får ikke to runder av det.',
};

/** Serverens egen setning når den har en, ellers setningen for koden. */
export function roundFailureText(reason: string, message?: string): string {
  return message ?? ownEntry(ROUND_FAILURES, reason) ?? generateFailureText(reason);
}
