// #3209: ordene i oppsettet av Byttelag, og setningene som settes sammen av en del
// og navnene. De bor bare her: nettet har ikke oppsettet, så `messages/no.json` har
// dem ikke. Navnene på spillene deles med hullsiden (`mixedRoundCopy.ts`).
import { matchupsForPart, MIXED_ROUND_HOLES, type MixedRoundPart, type MixedRoundScoring, type MixedRoundWithdrawal } from '../../../../lib/games/mixedRound';
import {
  filledStretches,
  type HoleStretch,
  type MixedRoundFact,
  type MixedRoundTemplate,
  type MixedRoundTie,
} from '../../../../lib/games/mixedRoundDraft';
import { formatNameList } from './display';
import { formatNumberNb } from './kavalkadeCopy';
import { MIXED_ROUND_TEXT } from './mixedRoundCopy';

export const MIXED_SETUP_TEXT = {
  // Spillersteget
  nextSetup: 'Neste: oppsettet',
  you: 'Deg',
  unknown: 'Ukjent spiller',
  guestHint: 'Gjester får et navn og et handicap, uten konto.',
  noPlayers: 'Du har ingen medspillere å velge fra ennå.',
  // «Velg oppsett»
  templatesTitle: 'Velg oppsett',
  templatesSub: 'Hvor ofte skal dere bytte?',
  templateLine: {
    nine_nine: 'Dere velger hva dere spiller',
    six_six_six: 'Alle er på lag med alle',
    three_by_six: 'Lag, singler og alle mot alle',
    own: 'Dere setter opp alle hullene selv',
  } satisfies Record<MixedRoundTemplate, string>,
  // «Oppsettet for runden»
  setupTitle: 'Oppsettet for runden',
  shuffle: 'Bland lagene',
  shuffled: 'Lagene er byttet.',
  pickGame: 'Velg spill',
  ownEmpty: 'Del opp de 18 hullene som dere vil.',
  addPart: 'Legg til del',
  bothNeedGame: 'Begge delene må ha et spill før du går videre.',
  allNeedGame: 'Alle 18 hull må ha et spill før du går videre.',
  pressToChange: 'Trykk på en del for å endre den.',
  // «Velg hull»
  pickHoles: 'Velg hull',
  pickHolesSub: 'Trykk på første og siste hull.',
  // «Hva spiller dere?»
  gameSub: 'Hva spiller dere?',
  bestBallLine: 'To mot to, beste score på laget teller',
  singlesLine: 'Én mot én, to matcher',
  // Arket
  game: 'Spill',
  holes: 'Hull',
  save: 'Lagre',
  whoTogether: 'Hvem spiller sammen?',
  whoMeets: 'Hvem møter hvem?',
  whenPoints: 'Når får dere poeng?',
  everyHole: 'På hvert hull',
  everyHoleTeam: 'Den beste scoren på laget teller. Begge på laget som vinner, får poeng.',
  everyHoleNet: 'Laveste netto får poeng.',
  everyHoleGross: 'Laveste score får poeng.',
  wholePartTeam: 'Laget som vinner flest hull, får poeng. Dere får dem når ingen kan ta igjen laget.',
  wholePartOwn: 'Den som vinner flest hull, får poeng. Poengene kommer når ingen kan ta igjen spilleren.',
  teamLevel: 'Er det likt til slutt, får ingen poeng.',
  whenLevel: 'Hva skjer når det er likt?',
  pointsPerHole: 'Poeng per hull',
  // «Klar?»
  setupRow: 'Oppsett',
  lockedAfterPublish: 'Oppsettet kan ikke endres etter publisering.',
  handicap: 'Handicap',
  scoring: { net: 'Netto', gross: 'Brutto' } satisfies Record<MixedRoundScoring, string>,
  shareBestBall: 'Andel i best ball',
  shareOwn: 'Andel i singler og alle mot alle',
  whenWithdrawn: 'Hvis noen trekker seg',
  withdrawal: {
    play_on: {
      label: 'Dere andre spiller videre',
      hint: 'Makkeren spiller alene. I singler vinner motstanderen hullet. I alle mot alle spiller resten videre.',
    },
    stop: {
      label: 'Hullene gir ingen poeng',
      hint: 'Hullene etter det siste hullet spilleren har score på, gir ingen poeng til noen. Poengene før det står.',
    },
  } satisfies Record<MixedRoundWithdrawal, { label: string; hint: string }>,
} as const;

/** Navnet på oppsettet (`draftName`), over delene og på «Klar?». */
export const SETUP_NAME: Record<MixedRoundTemplate, string> = {
  nine_nine: '9 + 9',
  six_six_six: '6 + 6 + 6',
  three_by_six: '3 + 3 + 3 + 3 + 3 + 3',
  own: 'Eget oppsett',
};

/** Tittelen på kortet på «Velg oppsett». */
export const TEMPLATE_TITLE: Record<MixedRoundTemplate, string> = { ...SETUP_NAME, own: 'Bygg din egen' };

/** «1–9», eller «12» for ett hull. */
export const stretchText = ({ from, to }: HoleStretch) => (from === to ? `${from}` : `${from}–${to}`);
export const holesTitle = (stretch: HoleStretch) => `Hull ${stretchText(stretch)}`;

export const lowestText = (scoring: MixedRoundScoring) =>
  scoring === 'net' ? MIXED_ROUND_TEXT.lowestNet : MIXED_ROUND_TEXT.lowestGross;

/** Hvem som er på lag eller møtes: «Selma og Aksel mot Tuva og Even». `names` er plassene 1–4. */
export function whoText(part: MixedRoundPart, names: readonly string[], scoring: MixedRoundScoring): string {
  if (part.game === 'all') return lowestText(scoring);
  return matchupsForPart(part)
    .map((sides) => sides.map((side) => side.map((seat) => names[seat - 1]).join(' og ')).join(' mot '))
    .join(', ');
}

/** Linja til i blokka når poengene ikke er det vanlige, ett per hull. `null` når de er det. */
export function pointsLine(part: MixedRoundPart): string | null {
  const { from, to, per, points } = part;
  const tie = 'tie' in part ? part.tie : 'none';
  const unit = per === 'part' ? ' samlet' : from === to ? '' : ' per hull';
  const head = per === 'part' || points > 1 ? `${points} poeng${unit}` : null;
  if (tie === 'half') {
    const half = formatNumberNb(points / 2);
    return head ? `${head}, ${half} ved likt` : `${half} poeng ved likt`;
  }
  if (tie === 'carry') return head ? `${head}, flyttes ved likt` : 'Poenget flyttes ved likt';
  return head;
}

/** Overskriften over poengene på arket. */
export const pointsLabel = (part: MixedRoundPart) =>
  part.per === 'part' || part.from === part.to
    ? `Poeng for hull ${stretchText(part)}`
    : MIXED_SETUP_TEXT.pointsPerHole;

export const wholePartText = (stretch: HoleStretch) => `Samlet for hull ${stretchText(stretch)}`;

export function tieText(tie: MixedRoundTie, { points, to }: MixedRoundPart): { label: string; hint?: string } {
  if (tie === 'none') return { label: 'Ingen får poeng' };
  if (tie === 'half') return { label: `${formatNumberNb(points / 2)} poeng til hver som står likt` };
  return { label: 'Poenget flyttes til neste hull', hint: `Er hull ${to} også likt, får ingen poeng.` };
}

/** Linja over delene i «Bygg din egen» til alle hullene har et spill. */
export function progressText(parts: readonly MixedRoundPart[]): string {
  const filled = filledStretches(parts);
  if (filled.length === 0) return MIXED_SETUP_TEXT.ownEmpty;
  const left = filled.reduce((sum, { from, to }) => sum - (to - from + 1), MIXED_ROUND_HOLES);
  return `Hull ${formatNameList(filled.map(stretchText))} er satt opp. ${left} hull igjen.`;
}

/** Setningen under delene (`draftFact`). */
export function factText(fact: MixedRoundFact): string {
  if (fact.kind === 'every_pair') return `Alle er på lag med alle i ${fact.holes} hull.`;
  if (fact.kind === 'one_switch') return 'Dere bytter lag én gang.';
  return 'Dere er på lag på de første ni hullene.';
}
