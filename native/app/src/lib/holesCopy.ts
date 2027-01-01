// #2255: teksten på «Hull for hull» i appen.
//
// Det meste står også på webbens «Hull for hull» (`leaderboard.common.*`,
// `leaderboard.soloStrokeplay.*`, `leaderboard.wolf.*`, `leaderboard.nines.*`,
// `leaderboard.roundRobin.*`, `leaderboard.aceyDeucey.*`,
// `leaderboard.bingoBangoBongo.*`, `game.home.hullForHull`) og låses tegn for
// tegn mot `messages/no.json` i `holesCopy.test.ts`. Unntakene er hardkodet i
// webbens visninger, ikke meldinger: `pointsUnit` («p»), «Wolf · » foran
// scoringen, « · » mellom Nines-varianten og scoringen, «Round Robin» under
// overskriften, « + » mellom partnerne i Round Robin, «Acey Deucey · » foran
// scoringen og navnene «Bingo», «Bango» og «Bongo» på prestasjonene.
// `notAvailable` finnes bare i appen. Samme mønster som `ticketCopy.ts`: appen
// har ingen i18n, så teksten er en håndkopi.
import {
  ninesPointsText,
  type NinesScoringKey,
  type NinesVariantKey,
} from '../../../../lib/leaderboard/ninesHoles';
import type { RoundRobinSegmentHolesKey } from '../../../../lib/leaderboard/roundRobinHoles';
import type { AceyDeuceyScoringKey } from '../../../../lib/leaderboard/aceyDeuceyHoles';
import { signedStrokes } from '../../../../lib/scorecard/scoreRail';

export const HOLES_TEXT = {
  /** Overskriften, og flisa på spillets side når runden er avsluttet. */
  heading: 'Hull for hull',
  standings: 'Stillingen',
  frontHeading: 'Ut',
  frontSub: 'Hull 1–9',
  backHeading: 'Inn',
  backSub: 'Hull 10–18',
  waiting: 'Venter',
  revealHiddenTitle: 'Resultatene avsløres etter runden',
  revealHiddenSub: 'Hull for hull åpnes når arrangøren avslutter spillet.',
  goodLuck: 'Lykke til.',
  /** Bunnteksten når runden er ferdig, som webbens `LeaderboardFooter`. */
  wellPlayed: 'Vel spilt',
  unknownPlayerFull: '(ukjent spiller)',
  unknownPlayer: '(ukjent)',
  /** Undertittelen i slagspill. */
  strokeplaySubtitle: 'Slagspill · Netto',
  /** Scoringen i undertittelen (Wolf, Nines). */
  netto: 'Netto',
  brutto: 'Brutto',
  /** Enheten bak poengene på hvert hull. */
  pointsUnit: 'p',
  notAvailable: 'Hull for hull finnes ikke for denne runden.',
} as const;

/**
 * `holes.patsome` og `holes.foursomes` (#2751): banneret og utslagsvalget på
 * hull-siden, tegn for tegn som på nettet.
 */
export const PATSOME_HOLE_TEXT = {
  fourballLabel: '4BBB · Hull 1–6',
  fourballRule: 'Spill din egen ball. Lagets beste resultat per hull teller.',
  greensomeLabel: 'Greensome · Hull 7–12',
  greensomeRule: 'Begge slår ut, velg det beste utslaget, så annethvert slag.',
  foursomesLabel: 'Foursomes · Hull 13–18',
  foursomesRule: 'Én ball, annethvert slag fra tee.',
} as const;

export const TEE_STARTER_TEXT = {
  patsomeQuestion: 'Hvem slår ut i foursomes for dere?',
  saveFailed: 'Noe gikk galt. Prøv igjen.',
} as const;

/** Spørsmålet i foursomes, på matchens første hull. */
export function foursomesQuestion(holeNumber: number): string {
  return `Hvem teer ut på hull ${holeNumber} for dere?`;
}

/** «Anna slår ut». */
export function teeHint(name: string): string {
  return `${name} slår ut`;
}

/** «7 hull». */
export function holesPlayedChip(count: number): string {
  return `${count} hull`;
}

/** «82 brutto». */
export function grossChip(count: number): string {
  return `${count} brutto`;
}

/** «Hull 4». */
export function holeNumberLabel(holeNumber: number): string {
  return `Hull ${holeNumber}`;
}

/** «Par 4 · SI 7». */
export function parSiChip(par: number, strokeIndex: number): string {
  return `Par ${par} · SI ${strokeIndex}`;
}

/**
 * Wolf (#2255 PR 3b): webbens `leaderboard.wolf.*`, låst i `holesCopy.test.ts`.
 * Netto og brutto står i `HOLES_TEXT`.
 */
export const WOLF_HOLES_TEXT = {
  wolfLabel: 'Wolf:',
  choiceLone: 'Lone Wolf',
  choiceBlind: 'Blind Wolf',
  choiceWaiting: 'Venter…',
  outcomeWolfVant: 'Wolf vant',
  outcomeAndreVant: 'Andre vant',
  outcomeLik: 'Lik',
  outcomeVenter: 'Venter',
  wolfSide: 'Wolf-side',
  andreSide: 'Andre',
} as const;

/** «Partner: Ola». */
export function wolfChoicePartner(partnerName: string): string {
  return `Partner: ${partnerName}`;
}

/** «brutto 5», ved siden av netto. */
export function wolfBruttoLabel(count: number): string {
  return `brutto ${count}`;
}

/** Linja under overskriften: «Wolf · Netto». */
export function wolfSubtitle(scoring: 'gross' | 'net'): string {
  return `Wolf · ${scoring === 'net' ? HOLES_TEXT.netto : HOLES_TEXT.brutto}`;
}

/**
 * Nassau (#2755): «Hull for hull» etter tegningen B3 (`Nassau-hull-B3-*`).
 * Bare i appen: nettets Nassau-hullside er en annen tegning. Kampenes navn,
 * «Delt», «Ingen vinner», «Deg» og «Delt ledelse» er tavlas
 * (`nassauBoardCopy.ts`). Tegningen har hardt mellomrom foran tallet i
 * «fra hull 5» og «leder med 1», så tallet aldri står alene på en linje.
 */
export const NASSAU_HOLES_TEXT = {
  legendWon: 'Vant hullet',
  legendTied: 'Delt',
  legendAlone: 'Alene i ledelsen ut oppgjøret',
  /** Initialene i mynten til den som ser på. */
  youInitials: 'Du',
  /** Pilene i hullkortet når det ikke er noe hull den veien (ellers «Hull 14»). */
  prevHole: 'Forrige hull',
  nextHole: 'Neste hull',
} as const;

/** Linja under overskriften: «Nassau · Netto». */
export function nassauSubtitle(scoring: 'gross' | 'net'): string {
  return `Nassau · ${scoring === 'net' ? HOLES_TEXT.netto : HOLES_TEXT.brutto}`;
}

/** Under gullstreken: «Alene i ledelsen fra hull 5». */
export function nassauAloneFromLabel(holeNumber: number): string {
  return `Alene i ledelsen fra hull\u00A0${holeNumber}`;
}

/**
 * Stillingen etter hullet: «Du leder med 1», «Anne-Kristine leder med 1».
 * Uten et forsprang å sammenligne (én spiller, eller ulikt antall hull) bare
 * «Du leder» eller «Anne-Kristine leder». `name` er `null` for den som ser på.
 */
export function nassauLeadLabel(name: string | null, lead: number | null): string {
  const who = name === null ? 'Du' : name;
  return lead === null ? `${who} leder` : `${who} leder med\u00A0${lead}`;
}

/** Det skjermleseren sier om en mynt: «Hull 11: Anne-Kristine vant hullet». */
export function nassauCoinLabel(
  holeNumber: number,
  outcome: 'won' | 'tied' | 'unplayed',
  winner: string | null,
): string {
  if (outcome === 'won' && winner !== null) return `Hull ${holeNumber}: ${winner} vant hullet`;
  return outcome === 'tied' ? `Hull ${holeNumber}: delt` : `Hull ${holeNumber}: ikke spilt`;
}

/**
 * Nines / Split Sixes (#2255 PR 3c): webbens `leaderboard.nines.*`, låst i
 * `holesCopy.test.ts`. Nøklene er de samme som modellen bærer
 * (`lib/leaderboard/ninesHoles.ts`).
 */
export const NINES_HOLES_TEXT = {
  variantNines: 'Nines',
  variantSplitSixes: 'Split Sixes',
  /** Til høyre i hodet på et hull som ikke er ferdig spilt. */
  ventePaaScore: 'Venter på score',
} as const;

/** Linja under overskriften: «Nines · Netto», «Split Sixes · Brutto». */
export function ninesSubtitle(variantKey: NinesVariantKey, scoringKey: NinesScoringKey): string {
  return `${NINES_HOLES_TEXT[variantKey]} · ${HOLES_TEXT[scoringKey]}`;
}

/** «9 poeng», potten på hullet. */
export function ninesPotLabel(pot: number): string {
  return `${pot} poeng`;
}

/** «brutto 5», ved siden av netto. */
export function ninesBruttoLabel(gross: number): string {
  return `brutto ${gross}`;
}

/**
 * Poengene fra potten: «4», og del-poeng med én desimal og norsk komma
 * («2,3»). Regelen er webbens (`ninesPointsText`); desimalen bygges her,
 * for Hermes har ikke ICU (samme grunn som `formatHcpNb` i `profileCopy.ts`).
 * Testen låser den mot webbens `formatNumber` for hver andel potten kan gi.
 */
export function ninesPoints(points: number): string {
  return ninesPointsText(points, (n) => n.toFixed(1).replace('.', ','));
}

/**
 * Round Robin (#2255 PR 3c): webbens `leaderboard.roundRobin.*`, låst i
 * `holesCopy.test.ts`. Utfallet og hull-spennet har de samme nøklene som
 * modellen bærer (`lib/leaderboard/roundRobinHoles.ts`).
 */
export const ROUND_ROBIN_HOLES_TEXT = {
  /** Linja under overskriften, hardkodet i webbens visning. */
  subtitle: 'Round Robin',
  /** Mellom de to sidene i konstellasjonen. */
  vsLabel: 'vs',
  /** Over siden som vant hullet. */
  vantHulletLabel: 'Vant hullet',
  /** Til høyre i hodet: delt hull, eller et hull som ikke er ferdig spilt. */
  outcomeChipTied: 'Delt',
  outcomeChipVenter: 'Venter',
  segmentHoles1: 'Hull 1–6',
  segmentHoles2: 'Hull 7–12',
  segmentHoles3: 'Hull 13–18',
} as const;

/** «Segment 2 · Hull 7–12». */
export function roundRobinSegmentLabel(segment: number, holesKey: RoundRobinSegmentHolesKey): string {
  return `Segment ${segment} · ${ROUND_ROBIN_HOLES_TEXT[holesKey]}`;
}

/** Partnerne på en side: «Ola + Kari». */
export function roundRobinSideNames(names: readonly string[]): string {
  return names.join(' + ');
}

/** «brutto 5», ved siden av netto. */
export function roundRobinBruttoLabel(gross: number): string {
  return `brutto ${gross}`;
}

/**
 * Acey Deucey (#2255 PR 3c): webbens `leaderboard.aceyDeucey.*`, låst i
 * `holesCopy.test.ts`. Poengene («+3», «0», «−3») kommer ferdig skrevet fra
 * modellen (`lib/leaderboard/aceyDeuceyHoles.ts`); «Venter» og netto/brutto
 * står i `HOLES_TEXT`.
 */
export const ACEY_DEUCEY_HOLES_TEXT = {
  /** Formatet foran scoringen under overskriften, hardkodet i webbens visning. */
  formatName: 'Acey Deucey',
} as const;

/** Linja under overskriften: «Acey Deucey · Netto». */
export function aceyDeuceySubtitle(scoringKey: AceyDeuceyScoringKey): string {
  return `${ACEY_DEUCEY_HOLES_TEXT.formatName} · ${HOLES_TEXT[scoringKey]}`;
}

/** «brutto 5», ved siden av netto. */
export function aceyDeuceyBruttoLabel(gross: number): string {
  return `brutto ${gross}`;
}

/**
 * Bingo Bango Bongo (#2255 PR 3c): webbens `leaderboard.bingoBangoBongo.*`,
 * låst i `holesCopy.test.ts`. Hintene har de samme nøklene som modellen bærer
 * (`lib/leaderboard/bingoBangoBongoHoles.ts`), og navnene på prestasjonene
 * har kategorien som nøkkel. «Venter» står i `HOLES_TEXT`.
 */
export const BINGO_BANGO_BONGO_HOLES_TEXT = {
  /** Linja under overskriften. */
  subtitle: 'Bingo Bango Bongo',
  /** Navnene på prestasjonene, hardkodet i webbens visning. */
  bingo: 'Bingo',
  bango: 'Bango',
  bongo: 'Bongo',
  /** Hintet under hver prestasjon. */
  firstOnGreen: 'først på green',
  nearestPin: 'nærmest hullet',
  firstInHole: 'først i hull',
  /** Til høyre i hodet når én spiller tok alle tre. */
  feietChip: 'Feiet',
  /** I stedet for radene på et hull som venter. */
  ingenPrestasjoner: 'Ingen prestasjoner registrert ennå.',
  /** Til høyre på en prestasjon ingen har fått. */
  ikkeSatt: 'ikke satt',
} as const;

/**
 * Best ball (#2255 PR 3d): webbens `leaderboard.holes.*` og
 * `leaderboard.common.teamLabel`, låst i `holesCopy.test.ts`. Hardkodet i
 * webbens drilldown, ikke i meldingene: «B» i forklaringen og « par» bak mot
 * par i heltefeltet.
 */
export const BEST_BALL_HOLES_TEXT = {
  /** Den halvfete bokstaven i forklaringen, foran `legendNetLabel`. */
  legendBest: 'B',
  legendNetLabel: '= brukt netto',
  legendFormat: 'initial · brutto · netto · vs par   →   lag',
  frontNineLabel: 'Ut · hull 1–9',
  backNineLabel: 'Inn · hull 10–18',
  summaryUt: 'Ut',
  summaryInn: 'Inn',
  totalLabel: 'Totalt',
  /** Under lagnavnet når laget ikke har spillere. */
  noPlayers: '(uten spillere)',
  /** Bak mot par i heltefeltet («+3 par»). */
  vsParSuffix: 'par',
  /**
   * #2625: bak summen i heltefeltet når spillet rangeres mot par («17 slag»),
   * webbens `common.slagLabel` (ikke lenger i store bokstaver, #2728).
   */
  strokesSuffix: 'slag',
  /** #2625: foran summen når spillet rangeres mot par («mot par · 34 slag»), webbens `common.vsParLabel`. */
  toParPrefix: 'mot par',
} as const;

/** «Lag 2 · 1. plass» øverst, som webbens topp (the number also for a named team, #2479). */
export function bestBallTeamHeader(teamNumber: number, rank: number): string {
  return `Lag ${teamNumber} · ${rank}. plass`;
}

/** «Lag 2», or the team's name (#2479). */
export function bestBallTeamLabel(teamNumber: number, teamName?: string): string {
  return teamName ?? `Lag ${teamNumber}`;
}

/** «4 hull vunnet». */
export function bestBallHolesWon(count: number): string {
  return `${count} hull vunnet`;
}

/** «Forrige · 1. Lag 3» og «Neste · 3. Lag 1»; a named team by its name (#2479). */
export function bestBallTeamNav(
  direction: 'prev' | 'next',
  rank: number,
  teamNumber: number,
  teamName?: string,
): string {
  return `${direction === 'prev' ? 'Forrige' : 'Neste'} · ${rank}. ${bestBallTeamLabel(teamNumber, teamName)}`;
}

/**
 * Det skjermleseren sier om én spiller på ett hull, i stedet for tallene:
 * «KH, brutto 5, +1 slag, netto 4», med «Brukt netto for laget: » foran når
 * nettoen er lagets ball. Plusshandicap sier «−1 slag» (#2635).
 */
export function bestBallPlayerAria(
  cell: { initial: string; grossText: string; extraStrokes: number; netText: string },
  used: boolean,
): string {
  const text = `${cell.initial}, brutto ${cell.grossText}, ${signedStrokes(cell.extraStrokes)} slag, netto ${cell.netText}`;
  return used ? `Brukt netto for laget: ${text}` : text;
}

/** Stjerna ved «P4» når andre kjønn har annen par: «Avvikende par for andre kjønn. Herrer: 4, …». */
export function bestBallParAsideAria(genders: string): string {
  return `Avvikende par for andre kjønn. ${genders}.`;
}
