// native/app/src/lib/teamsCopy.ts
// #3097 PR 5: ordene på spillersteget («Hvem skal spille?»), brettet nederst,
// lagskjermen og kategoritegnet med arket.
//
// Speilet ordrett fra nettets `messages/no.json`: `wizard.stepTitle.4`,
// `wizard.footer.*`, `wizard.sections.players.*` (kortene, brettet, telleren),
// `wizard.sections.teams.*` (lagskjermen) og `game.players.guestForm.tee*`
// (kategoriene). `teamsCopy.test.ts` krever tegn for tegn likhet, så en endring
// på nettet gjør CI rød til appen følger etter.
//
// App-egne er de to linjene i kategoriarket som nettet ikke har ennå: tallene for
// teen («CR 70,1 · Slope 125») og banehandicapet. Begge er gått gjennom
// humanizer-sjekken.
import { MODE_LABELS } from '../../../../lib/scoring/modes/types';
import type { PickerSubtitle, StepFourInstruction } from '../../../../lib/wizard/pickerSubtitle';
import type { StepFourMissing, StepFourMissingKey } from '../../../../lib/wizard/stepFourPlayers';
import { formatNameList } from './display';
import { lineupTranslator } from './formatPickCopy';
import type { TeeGenderUi } from './wizardPayload';

export const PLAYERS_TEXT = {
  /** `wizard.stepTitle.4`. */
  title: 'Hvem skal spille?',
  kickerFriends: 'Vennene dine · sist spilt først',
  kickerClub: 'Medlemmene i klubben · sist spilt først',
  searchPlaceholder: 'Søk etter navn',
  hcp: (hcp: string) => `HCP ${hcp}`,
  showAll: (count: number) => `Vis alle ${count}`,
  pendingName: 'Invitert',
  waitingChip: 'Venter',
  noSearchResults: 'Ingen treff på søket.',
  counterSingular: (count: number) => `${count} spiller valgt`,
  counterPlural: (count: number) => `${count} spillere valgt`,
  counterMatchplay: (count: number) => `${count} av 2 spillere valgt`,
  trayCount: (selected: number, target: number) => `${selected} av ${target}`,
  trayMissing: (missing: number) => (missing === 1 ? 'én til' : `${missing} til`),
  trayOver: (over: number) => (over === 1 ? 'én mer enn planlagt' : `${over} flere enn planlagt`),
  trayMore: (count: number) => `+${count}`,
} as const;

/** `wizard.footer.*`: knappen i brettet og under lagskjermen. */
export const FOOTER_TEXT = {
  next: 'Neste',
  nextReady: 'Neste: Klar?',
  nextTeams: 'Neste: lagene',
  nextSides: 'Neste: sidene',
} as const;

/** `wizard.sections.teams.*`, ordrett. */
export const TEAMS_TEXT = {
  sidesHeading: 'Sider',
  sidesDescription:
    'Matchplay er 1v1. Tilordne én spiller til Side 1 og én til Side 2. Spillere uten side er ikke med i matchen.',
  sideTeamLabel: (team: number) => `Side ${team}`,
  teamsHeading: 'Lag',
  teamsDescTeamMatchplay: 'To sider à 2 spillere. Hver side må ha eksakt 2 spillere.',
  /** «Inntil N lag à S»-linjene er like i ordlyden; bare tallene skiller. */
  teamsDesc: (maxTeams: number, size: number) =>
    `Inntil ${maxTeams} lag à ${size} spillere. Hvert lag må ha enten 0 eller ${size} spillere. Tomme lag publiseres ikke.`,
  /** Når formatet også tar et lag med én mindre (`allowedTeamSizes`). */
  teamsDescShort: (maxTeams: number, size: number) =>
    `Inntil ${maxTeams} lag à ${size} spillere. Minst ett lag må ha ${size}, resten kan ha ${size - 1}. Tomme lag publiseres ikke.`,
  drawRandomButton: 'Trekk tilfeldig',
  clearTeamsButton: 'Tøm lag',
  balanceButton: 'Jevne lag',
  teamHcpSum: 'Sum HCP',
  teamHcpAverage: 'Snitt HCP',
  balanceExplain: 'Den beste spiller med den svakeste, og så videre.',
  balanceExplainSides: 'Den beste og den svakeste spiller på samme side.',
  balanceSpreadSum: (spread: string) =>
    `Det skiller ${spread} i samlet handicap mellom sterkeste og svakeste lag.`,
  balanceSpreadAverage: (spread: string) =>
    `Det skiller ${spread} i snitthandicap mellom sterkeste og svakeste lag.`,
  balanceSpreadSides: (spread: string) => `Det skiller ${spread} i samlet handicap mellom sidene.`,
  balanceUncounted: (count: number) =>
    count === 1
      ? `${count} spiller er ikke regnet med fordi profilen ikke er fullført.`
      : `${count} spillere er ikke regnet med fordi profilen ikke er fullført.`,
  /** `selectedStrip*` uten `<b>`: det fete navnet står i en egen `Text`. */
  selectedLead: (name: string) => `${name} er valgt.`,
  selectedTeam: (name: string) => `Trykk på laget ${name} skal til.`,
  selectedSide: (name: string) => `Trykk på siden ${name} skal til.`,
  selectedSwap: (name: string) => `Trykk på spilleren ${name} skal bytte med.`,
  cancel: 'Avbryt',
  moveHere: 'Flytt hit',
  moveHereLabel: (name: string, team: number) => `Flytt ${name} til lag ${team}`,
  moveHereSideLabel: (name: string, team: number) => `Flytt ${name} til side ${team}`,
  swapLabel: (name: string, other: string) => `Bytt ${name} med ${other}`,
  unassignedHeading: 'Uten lag',
  unassignedSidesHeading: 'Uten side',
  teamLabel: (team: number) => `Lag ${team}`,
  /** #2479: the name field on a team or side card, for the screen reader. */
  teamNameLabel: (team: number) => `Navn på lag ${team}`,
  sideNameLabel: (team: number) => `Navn på side ${team}`,
  /** #2479: over the team cards, where the count stood (the drawing's hint). */
  teamNameHint: 'Trykk på navnet for å endre',
  flightsHeading: 'Flights',
  flightsDescription:
    'Standard: lag 1 + 2 = flight 1, lag 3 + 4 = flight 2. Endre per spiller om dere spiller i flere flighter.',
  startTimesHeading: 'Starttider',
  startTimesFirstOut: (time: string) => `Første ut ${time}`,
  startTimesAllOut: (time: string) => `Alle går ut ${time}`,
  startTimesFirst: 'Først',
  startTimesOffset: (minutes: number) => `+${minutes} min`,
  /** `startGroupTeams`: «Lag 3», «Lag 1 og 2». */
  startGroupTeams: (teams: readonly number[]) => `Lag ${formatNameList(teams.map(String))}`,
  teeIntervalHeading: 'Tid mellom flightene',
  teeIntervalChoice: (minutes: number) => `${minutes} min`,
  startTimesNote: 'Invitasjonen og spillets side sier når hver spiller går ut.',
  startTimesNoteFlight: (time: string, flight: number) =>
    `Invitasjonen og spillets side sier når hver spiller går ut, for eksempel «Du går ut ${time} i flight ${flight}».`,
  startTimesNoteTeam: (time: string, team: number) =>
    `Invitasjonen og spillets side sier når hver spiller går ut, for eksempel «Du går ut ${time} med lag ${team}».`,
  flightLabel: (flight: number) => `Flight ${flight}`,
  teamBadge: (team: number) => `Lag ${team}`,
  teePerPlayerHeading: 'Tee per spiller',
  teePerPlayerDescription: 'Trykk på teen eller kategorien for å bytte.',
  categoryNotRated: 'Tee-en mangler rating for denne kategorien',
  categoryChipAria: (name: string, category: string) => `Kategori for ${name}: ${category}`,
} as const;

/** Tee-tegnet og arket (#3097 tillegg 3, #3105). Ordene fra `wizard.sections.teams`. */
export const TEE_TEXT = {
  chipAria: (name: string, tee: string) => `Tee for ${name}: ${tee}`,
  sheetTitle: (name: string) => `${name} spiller fra`,
  roundTee: 'rundens tee',
  ratingMissing: 'mangler tall',
  categoryNote: (tee: string) => `Tallene gjelder ${tee}.`,
  // App-egen, som `CATEGORY_TEXT.courseHandicap`: banehandicapet fra den valgte
  // teen og fra rundens tee (nettets `courseHandicapLineFrom`, uten punktum).
  courseHandicapFrom: (value: number, roundTee: string, roundValue: number) =>
    `${CATEGORY_TEXT.courseHandicap(value)} (fra ${roundTee}: ${plusHandicap(roundValue)})`,
} as const;

/** Kategoritegnet og arket (#3097 tillegg 3). Ordene fra `game.players.guestForm` og `wizard.sections.teams`. */
export const CATEGORY_TEXT = {
  sheetTitle: (name: string) => `${name} spiller som`,
  labels: { M: 'Herre', D: 'Dame', J: 'Junior' } satisfies Record<TeeGenderUi, string>,
  // App-egen: tallene for teen i kategorien.
  rating: (courseRating: number, slope: number) =>
    `CR ${courseRating.toFixed(1).replace('.', ',')} · Slope ${slope}`,
  // App-egen: hva banehandicapet blir fra den kategorien.
  courseHandicap: (value: number) => `Banehandicap blir ${plusHandicap(value)}`,
} as const;

/** Golfbox-stil: et banehandicap under null er pluss. */
function plusHandicap(value: number): string {
  return value < 0 ? `+${-value}` : String(value);
}

/** Et handicap-tall med én desimal og komma, som nettets `formatNumber` på bokmål. */
export function oneDecimalNb(value: number): string {
  return value.toFixed(1).replace('.', ',');
}

/** `wizard.stepSubText.step4*`: «Velg …»-linja per format (`stepFourInstruction`). */
export function instructionText(instruction: StepFourInstruction): string {
  switch (instruction.kind) {
    case 'bestBall':
      return 'Velg et partall spillere, så fordeler du lag og flights';
    case 'singles':
      return 'Velg 2 spillere og sett én på hver side';
    case 'teamMatchplay':
      return 'Velg 4 spillere og sett to på hver side';
    case 'parStableford':
      return 'Velg minst 2 spillere fordelt to og to på lag';
    case 'teamSize':
      return `Velg minst ${instruction.teamSize} spillere, så fordeler du lag`;
    case 'patsome':
      return 'Velg minst 4 spillere, fordelt to og to på lag';
  }
}

/**
 * Linja under «Hvem skal spille?» på velgeren (`wizard.step4.pickerSubtitle*`),
 * «Best ball · 4 spillere, 2 lag à 2», som nettets `pickerSubText`. Hva linja sier,
 * avgjør den delte `pickerSubtitle`; ordene for lag og spillere er
 * `lineupTranslator` (`wizard.formatGrid.lineup`).
 */
export function pickerSubtitleText(format: string, sub: PickerSubtitle): string {
  if (sub.kind === 'formatOnly') return format;
  if (sub.kind === 'instruction') return `${format} · ${instructionText(sub.instruction)}`;
  const players = lineupTranslator('players', { count: sub.players });
  if (sub.kind === 'players') return `${format} · ${players}`;
  const { lineup } = sub;
  const lineupText =
    lineup.kind === 'versus'
      ? lineupTranslator('sides', { count: lineup.perSide })
      : lineup.kind === 'teams'
        ? lineupTranslator('teams', { teams: lineup.teams, size: lineup.size })
        : lineup.kind === 'unevenTeams'
          ? lineupTranslator('unevenTeams', {
              full: lineup.full,
              size: lineup.size,
              short: lineup.short,
              shortSize: lineup.size - 1,
            })
          : lineupTranslator('wolf', { opponents: lineup.opponents });
  return `${format} · ${players}, ${lineupText}`;
}

const plural = (n: number, one: string, other: string) => (n === 1 ? one : other);

/** `wizard.form.missing`: tingene steg 4 kan mangle, ordrett. */
export const MISSING_TEXT: Record<StepFourMissingKey, (v: { count?: number; remaining?: number }) => string> = {
  twoPlayers: () => '2 spillere',
  oneMorePlayer: () => '1 spiller til',
  tooManyMatchplay: () => 'for mange spillere — matchplay krever nøyaktig 2',
  onePerSide: () => 'én spiller på hver side',
  bestBallMin: () => 'minst 2 spillere (partall, fordelt 2 per lag)',
  bestBallOdd: () => 'partall antall spillere (lag à 2)',
  bestBallAssign: () => 'lagfordeling (2 per lag)',
  flightAssign: () => 'flightfordeling',
  min2players: () => 'minst 2 spillere',
  evenCount: () => 'partall antall spillere',
  parAssign: () => 'lagfordeling (par à 2)',
  minCountPlayers: (v) => `minst ${v.count} spillere`,
  teamOdd2: () => 'partall antall spillere (lag à 2)',
  teamOdd3: () => 'antall spillere delelig på 3 (lag à 3)',
  teamOdd4: () => 'antall spillere delelig på 4 (lag à 4)',
  teamOdd3Short: () => 'antall spillere som kan deles i lag på 3 og 2 (lag à 3)',
  teamOdd4Short: () => 'antall spillere som kan deles i lag på 4 og 3 (lag à 4)',
  teamAssign2: () => 'lagfordeling (lag à 2)',
  teamAssign3: () => 'lagfordeling (lag à 3)',
  teamAssign4: () => 'lagfordeling (lag à 4)',
  wolfUnderMin: (v) => `${v.remaining} ${plural(v.remaining!, 'spiller', 'spillere')} til (minst 3)`,
  wolfTooMany: () => 'for mange spillere — Wolf tar 3 til 5',
  nassauMin: (v) => plural(v.remaining!, 'minst 1 spiller til', 'minst 2 spillere'),
  nassauTooMany: () => 'for mange spillere — Nassau tar maks 16',
  skinsTooMany: () => 'for mange spillere — Skins tar maks 16',
  bbbTooMany: () => 'for mange spillere — Bingo Bango Bongo tar maks 4',
  ninesUnderMin: (v) => plural(v.remaining!, '1 spiller til', `${v.remaining} spillere til`),
  ninesTooMany: () => 'for mange spillere — Nines krever nøyaktig 3',
  rrUnderMin: (v) => `${v.remaining} ${plural(v.remaining!, 'spiller til', 'spillere til')}`,
  rrTooMany: () => 'for mange spillere — Round Robin krever nøyaktig 4',
  aceyTooMany: () => 'for mange spillere — Acey Deucey krever nøyaktig 4',
  miniCupTooMany: () => `for mange spillere — ${MODE_LABELS.mini_cup} krever nøyaktig 4`,
  mixedRoundTooMany: () => `for mange spillere — ${MODE_LABELS.mixed_round} krever nøyaktig 4`,
  patsomeUnderMin: (v) => plural(v.remaining!, 'minst 1 spiller til', `minst ${v.remaining} spillere til`),
  patsomeOdd: () => 'partall antall spillere (lag à 2)',
  patsomeAssign: () => 'lagfordeling (lag à 2)',
  teamMatchplayUnderMin: (v) => plural(v.remaining!, '1 spiller til', `${v.remaining} spillere til`),
  teamMatchplayTooMany: () => 'for mange spillere (2 på hver side)',
  teamMatchplayAssign: () => 'sidefordeling (2 på hver side)',
  soloMin: () => 'minst én spiller',
};

/** Linja under en grå «Neste» på steg 4: `wizard.disabledHint.step4Prefix`. */
export function missingLine(missing: StepFourMissing): string {
  const values = 'values' in missing ? missing.values : {};
  return `Mangler: ${MISSING_TEXT[missing.key](values)}`;
}
