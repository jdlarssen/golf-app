// native/app/src/lib/formatSetupCopy.ts
// #2753 D3: oppsettet for formatene appen fikk i D3, med nettets ord
// (`wizard.sections.*` i `messages/no.json`). Paritetstesten ved siden av låser
// dem tegn for tegn.
import { teamSizeFit } from '../../../../lib/games/teamFormatLimits';
import type { FourSeatPairing } from '../../../../lib/games/fourSeats';
import { buildMiniCupConfig, type MiniCupTieRule } from '../../../../lib/games/miniCup';
import type { GameMode } from '../../../../lib/scoring/modes/types';

/** `wizard.sections.patsome`. */
export const PATSOME_TEXT = {
  legend: 'Patsome-oppsett',
  segments: [
    {
      holes: 'Hull 1–6',
      format: '4BBB.',
      body: 'Begge spiller sin egen ball, og lagets beste stableford-poeng per hull teller.',
    },
    {
      holes: 'Hull 7–12',
      format: 'Greensome.',
      body: 'Begge slår ut, dere velger det beste utslaget, og så slår dere annethvert slag.',
    },
    {
      holes: 'Hull 13–18',
      format: 'Foursomes.',
      body: 'Dere deler én ball og slår annethvert slag, også fra tee.',
    },
  ],
  handicapNote:
    'Netto bruker riktig handicap per segment: andelen du velger i 4BBB, 60/40 i greensome og 50\u00a0% av summen i foursomes.',
  /** #3002 (F24): andelen på hull 1–6, under Netto. */
  fourballAllowanceLabel: 'Handicap-andel på hull 1–6 (%)',
  fourballAllowanceHint: 'NGF anbefaler 85 for 4BBB. Hull 7–18 har egne regler.',
  scoringFrom: 'Poeng fra',
  net: 'Netto',
  netDesc: 'Handicap-justert',
  gross: 'Brutto',
  grossDesc: 'Rå slag',
} as const;

/** `wizard.sections.nassau` (#2755). */
export const NASSAU_SETUP_TEXT = {
  legend: 'Nassau-oppsett',
  scoringLabel: 'Scoring',
  scoringDescription:
    'Nassau er tre oppgjør i ett: de første ni hullene, de siste ni og alle 18 samlet. Her velger du om handicap eller brutto avgjør hvert oppgjør.',
  scoringNet: 'Med handicap (netto)',
  scoringGross: 'Brutto',
  scoringAriaLabel: 'Nassau-scoring',
} as const;

/** `wizard.sections.startHole.note` (#3174). Når den vises, bor i `showsStartHoleNote`. */
export const START_HOLE_NOTE = 'Start på hull 1. Tørny regner fra hull 1 til 18.';

/** `wizard.sections.wolf` (#2880). */
export const WOLF_SETUP_TEXT = {
  legend: 'Wolf-oppsett',
  scoringLabel: 'Scoring',
  scoringDescription:
    'Her velger du om Wolf-scoringen bruker spillernes handicap-slag, eller om beste rene bruttoslag avgjør hvert hull.',
  scoringNet: 'Med handicap (netto)',
  scoringGross: 'Brutto',
  scoringAriaLabel: 'Wolf-scoring',
  startNote: 'Rotasjonen trekkes når runden starter.',
} as const;

/** `wizard.sections.skins` (#2880). */
export const SKINS_SETUP_TEXT = {
  legend: 'Skins-oppsett',
  scoringLabel: 'Scoring',
  scoringDescription:
    'Hvert hull er verdt 1 skin. Deler to eller flere spillere hullet, ruller skinnet videre til neste hull (da verdt 2, så 3, osv.), helt til én vinner alene og tar hele potten.',
  scoringNet: 'Med handicap (netto)',
  scoringGross: 'Brutto',
  scoringAriaLabel: 'Skins-scoring',
} as const;

/** `wizard.teamSize`: kortene for lagstørrelsen i scramble-familien. */
export const TEAM_SIZE_TEXT = {
  legend: 'Velg lagstørrelse',
  sizes: { 2: 'Par', 3: 'Tremannslag', 4: '4-mann' } as Record<2 | 3 | 4, string>,
  hints: { 2: '2 spillere', 3: '3 spillere', 4: '4 spillere' } as Record<2 | 3 | 4, string>,
  /** `wizard.teamSize.needs`: for få spillere til størrelsen. */
  needs: (count: number) => `trenger ${count}`,
  /** `wizard.teamSize.notWith`: antallet deles ikke i den størrelsen. */
  notWith: (count: number) => `går ikke opp med ${count}`,
} as const;

/**
 * Hvorfor et kort for lagstørrelsen er grått (#2453, #3097): «trenger 6» eller
 * «går ikke opp med 10», etter den delte `teamSizeFit`, som nettets
 * `useTeamSizeReason`. `null` når kortet kan velges; det valgte kortet er aldri
 * grått, og uten antall (klubbturnering) kan alle velges.
 */
export function teamSizeReason(
  mode: GameMode,
  size: number,
  count: number | null,
  selected: boolean,
): string | null {
  if (selected) return null;
  const fit = teamSizeFit(mode, size, count);
  if (fit.kind === 'fits') return null;
  return fit.kind === 'needs' ? TEAM_SIZE_TEXT.needs(fit.players) : TEAM_SIZE_TEXT.notWith(fit.count);
}

/** Formatene med laghandicap i prosent av lagets snitt (`TeamHandicapField`). */
export type ScrambleMode = 'texas_scramble' | 'ambrose' | 'florida_scramble';

/** `wizard.allowanceProps.texas|ambrose|florida`, og `sumEquivalent`. */
export const TEAM_HANDICAP_TEXT = {
  legend: 'Laghandicap',
  description: 'Laget spiller på en andel av spillernes banehandicap. Tørny regner det om til slag per hull.',
  /** #3002 (F23): de to valgene under Netto, og NGFs tabell per lagstørrelse. */
  ruleNgfTitle: 'Standard',
  /** «B: formelen» (eieren 27.11): i Ambrose er «Standard» formelen. */
  ambroseStandardHelper: 'Ambrose-formelen: laget spiller på halve snittet av spillernes banehandicap.',
  rulePctTitle: 'Egen prosent',
  ngfHelper: {
    2: 'NGF vekter hver spiller etter banehandicap, fra lavest til høyest: 35 og 15\u00a0%.',
    3: 'NGF vekter hver spiller etter banehandicap, fra lavest til høyest: 30, 20 og 10\u00a0%.',
    4: 'NGF vekter hver spiller etter banehandicap, fra lavest til høyest: 25, 20, 15 og 10\u00a0%.',
  } as Record<2 | 3 | 4, string>,
  bruttoHelper:
    'Ingen laghandicap — laveste bruttoscore per hull per lag vinner. Scratch-format.',
  inputLabel: 'Prosent av lagets snitthandicap',
  nettoHelper: {
    texas_scramble: {
      2: 'Startverdi for 2-mannslag: 50 (25\u00a0% av summen).',
      3: 'Startverdi for 3-mannslag: 45 (15\u00a0% av summen).',
      4: 'Startverdi for 4-mannslag: 40 (10\u00a0% av summen).',
    },
    ambrose: {
      2: 'Ambrose-formelen gir alltid halve snittet: 50 (25\u00a0% av summen for 2-mannslag).',
      3: 'Ambrose-formelen gir alltid halve snittet: 50 (16,7\u00a0% av summen for 3-mannslag).',
      4: 'Ambrose-formelen gir alltid halve snittet: 50 (12,5\u00a0% av summen for 4-mannslag).',
    },
    florida_scramble: {
      3: 'Startverdi for 3-mannslag: 45 (15\u00a0% av summen).',
      4: 'Startverdi for 4-mannslag: 40 (10\u00a0% av summen).',
    },
  } as Record<ScrambleMode, Partial<Record<2 | 3 | 4, string>>>,
} as const;

/** «Valget ditt tilsvarer 12,5\u00a0% av summen av banehandicapene.» Én desimal, som nettets `Intl`. */
export function sumEquivalentText(sumPct: number): string {
  const rounded = Math.round(sumPct * 10) / 10;
  return `Valget ditt tilsvarer ${String(rounded).replace('.', ',')}\u00a0% av summen av banehandicapene.`;
}

/** `wizard.sections.shamble`. */
export const SHAMBLE_TEXT = {
  legend: 'Shamble-oppsett',
  teamSizeLabel: 'Lagstørrelse',
  teamSize: { 3: '3-mannslag', 4: '4-mannslag' } as Record<3 | 4, string>,
  teamSizeDesc: { 3: '3 spillere per lag', 4: '4 spillere per lag' } as Record<3 | 4, string>,
  variantLabel: 'Variant',
  variantShamble: 'Shamble',
  variantShambleDesc: 'De 2 beste teller',
  variantChampagne: 'Champagne Scramble',
  variantChampagneDesc: 'Velg antall',
  countLabel: 'Antall som teller',
  countSingle: 'laveste score',
  countPlural: 'laveste scorer',
  scoringLabel: 'Tellemåte',
  net: 'Netto',
  netDesc: 'Handicap-justert',
  gross: 'Brutto',
  grossDesc: 'Rå slag',
  allowanceLabel: 'Handicap-andel (%)',
  allowanceHint: 'Andel av spillerens handicap som teller. 100 = fullt banehandicap (standard).',
} as const;

/**
 * Oppsettet av en Minicup (#3199), fra tegningen. Nettet har ikke skjermen, så
 * tekstene bor bare her. Navnet på spillformen står i `APP_MODE_LABELS`.
 */
export const MINI_CUP_SETUP_TEXT = {
  next: 'Neste: semifinalene',
  intro: 'Hull 1–9: to semifinaler. Hull 10–18: vinnerne spiller finale, og de to andre bronsefinale.',
  pairingLabel: 'Hvem møter hvem i semifinalene?',
  notFourYet:
    'Dere er ikke fire ennå. Nummer 1 møter nummer 2, og nummer 3 møter nummer 4. De som kommer til, får plass i den rekkefølgen de bekrefter.',
  tieLabel: 'Hva skjer når en match ender likt?',
  ties: {
    last_hole_won: { title: 'Sist vunnet hull', hint: 'Den som vant et hull sist, vinner matchen.' },
    fewest_strokes: { title: 'Færrest slag', hint: 'Den med færrest slag netto på matchens hull vinner.' },
  } satisfies Record<MiniCupTieRule, { title: string; hint: string }>,
  tieNote: 'Regelen gjelder alle fire matchene.',
  /** En på lista uten navn: deg selv før profilen er lest, og en annen. */
  you: 'Deg',
  unknownPlayer: 'Ukjent spiller',
  /** Raden og linja under på «Klar?». */
  readyLabel: 'Semifinaler',
  readyBySeat: '1 mot 2 og 3 mot 4',
  readyNote: 'Semifinalene kan ikke endres etter publisering.',
} as const;

/**
 * «Selma mot Aksel, Tuva mot Even». `names` har de fire i listas rekkefølge:
 * plass n er `names[n - 1]`, som den delte byggeren gir plassene.
 */
export function semifinalsLine(pairing: FourSeatPairing, names: readonly string[]): string {
  return buildMiniCupConfig({ pairing })
    .matches.slice(0, 2)
    .map(({ sides }) => sides.map((side) => ('seat' in side ? names[side.seat - 1] : '')).join(' mot '))
    .join(', ');
}
