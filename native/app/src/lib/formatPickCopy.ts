// native/app/src/lib/formatPickCopy.ts
// #3097 PR 3: ordene i rammen rundt «Nytt spill» og på steg 2, «Hva skal dere
// spille?».
//
// Speilet ordrett fra nettets `messages/no.json`: `wizard.createDoor.kicker`,
// `wizard.stepCounter`, `wizard.stepTitle.2`, `wizard.footer.next`,
// `wizard.playerCount`, `wizard.formatGrid`, `wizard.formatCards.<slug>`,
// `formatGuide.helper` og `modes.playStyle`. `formatPickCopy.test.ts` krever
// likhet tegn for tegn, også for malene med tall i, så en endring på nettet gjør
// CI rød til appen følger etter.
import type { LineupTranslator } from '../../../../lib/wizard/formatLineup';
import type { Goal, Level } from '../../../../lib/formats/recommendFormat';
import type { PlayStyle } from '../../../../lib/scoring/modes/types';
import type { AppGameMode } from './appFormats';

/** `{n} spiller` / `{n} spillere`, nettets `{count, plural, one {# spiller} other {# spillere}}`. */
const players = (count: number) => `${count} ${count === 1 ? 'spiller' : 'spillere'}`;

/** Rammen: kickeren i toppen, titlene og knappen nederst. */
export const WIZARD_TEXT = {
  /** `wizard.createDoor.kicker`. */
  entry: 'Nytt spill',
  /** `wizard.back`: pila i toppen. */
  back: 'Tilbake',
  /** `wizard.footer.next`. */
  next: 'Neste',
  /** `wizard.stepTitle.2` (1 står i `arrangementCopy.ts`, 5 i `readyCopy.ts`). */
  formatTitle: 'Hva skal dere spille?',
  /** `wizard.disabledHint.step2NoFormat`. */
  noFormat: 'Velg spillform først',
} as const;

/** «Nytt spill · Steg 2 av 5», nettets kicker (`createDoor.kicker` · `stepCounter`). */
export function wizardKicker(step: number, total: number): string {
  return `${WIZARD_TEXT.entry} · Steg ${step} av ${total}`;
}

/** «Dere er − 4 + spillere» (`wizard.playerCount`). */
export const PLAYER_COUNT_TEXT = {
  legend: 'Hvor mange er dere?',
  prefix: 'Dere er',
  suffix: (count: number) => (count === 1 ? 'spiller' : 'spillere'),
  lessAriaLabel: 'Én spiller færre',
  moreAriaLabel: 'Én spiller til',
  countAriaLabel: players,
} as const;

/** Formatlista (`wizard.formatGrid`). */
export const FORMAT_GRID_TEXT = {
  legend: 'Velg spillform',
  groupPrimary: 'Vanligst',
  groupSecondary: 'Flere muligheter',
  emptyState: 'Juster antall spillere, eller velg en annen type arrangement.',
  recommendedFor: (count: number) => `Anbefalt for ${players(count)}`,
  others: 'Andre som passer',
  seeAll: (count: number) => `Se alle ${count} som passer`,
  rules: 'Reglene',
  rulesAriaLabel: (name: string) => `Reglene for ${name}`,
  chosen: 'Valgt',
  change: 'Bytt',
  changeAriaLabel: (name: string) => `Bytt spillform. Valgt: ${name}`,
  questionsKicker: 'Usikker? To spørsmål',
  noTeamFormat: (count: number) => `Ingen lagformat går opp med ${players(count)}.`,
  noStakesFormat: (count: number) =>
    `Ingen av spillene med litt på spill går opp med ${players(count)}.`,
  notWithCount: (name: string, count: number) => `${name} går ikke opp med ${players(count)}.`,
  /** `wizard.formatGrid.lineup.versus`: ordet mellom sidene i prikkfiguren. */
  versus: 'mot',
} as const;

/**
 * `wizard.formatGrid.lineup` som oversetter for den delte `formatLineupText`,
 * så «2 mot 2» og «3 lag à 2» lages med nettets regel.
 */
export const lineupTranslator: LineupTranslator = (key, v) => {
  switch (key) {
    case 'sides':
      return `${v.count} mot ${v.count}`;
    case 'teams':
      return v.teams === 1 ? `ett lag à ${v.size}` : `${v.teams} lag à ${v.size}`;
    case 'unevenTeams':
      return `${v.full === 1 ? 'ett lag' : `${v.full} lag`} à ${v.size} og ${v.short === 1 ? 'ett' : String(v.short)} à ${v.shortSize}`;
    case 'teamSizesTwo':
      return `${v.first} eller ${v.second} per lag`;
    case 'teamSizesRange':
      return `${v.min}–${v.max} per lag`;
    case 'wolf':
      return `1 mot ${v.opponents}`;
    case 'players':
      return players(v.count!);
  }
};

/** `modes.playStyle`: «Solo», «Lag», «Solo eller lag». */
export const PLAY_STYLE_TEXT: Record<PlayStyle, string> = {
  solo: 'Solo',
  individual: 'Solo',
  team: 'Lag',
  flexible: 'Solo eller lag',
};

/** Linja under navnet på det store kortet: «Solo · 4 spillere» (nettets `metaLine`). */
export function metaLineText(style: PlayStyle | 'unknown', lineup: string): string {
  return style === 'unknown' ? lineup : `${PLAY_STYLE_TEXT[style]} · ${lineup}`;
}

/** Kortene (`wizard.formatCards.<slug>`): linja i lista, setningen og knappen på det store kortet. */
export const FORMAT_CARD_TEXT: Record<AppGameMode, { line: string; pitch: string; choose: string }> = {
  stableford: {
    line: 'Alle mot alle · poeng per hull',
    pitch: 'Du samler poeng på hvert hull. Et dårlig hull gir null poeng og ødelegger ikke hele runden.',
    choose: 'Velg stableford',
  },
  modified_stableford: {
    line: 'Stableford der poengene kan gå i minus',
    pitch:
      'Stableford med proffskala. Birdie og bedre gir mye, mens et dårlig hull gir minuspoeng. For dem som liker å satse.',
    choose: 'Velg modifisert stableford',
  },
  singles_matchplay: {
    line: 'Én mot én, hull for hull',
    pitch:
      'Dere spiller om hvert hull. Færrest slag vinner hullet, og den som vinner flest hull, vinner matchen.',
    choose: 'Velg matchplay',
  },
  best_ball: {
    line: 'Lagets beste score teller på hvert hull',
    pitch: 'Den beste scoren på laget teller på hvert hull. Perfekt når nivået i gjengen er ulikt.',
    choose: 'Velg best ball',
  },
  greensome_matchplay: {
    line: 'Begge slår ut, så annethvert slag',
    pitch:
      'Begge slår ut, dere velger det beste utslaget og slår annenhver gang derfra. To mot to, hull for hull.',
    choose: 'Velg greensome',
  },
  wolf: {
    line: 'Ulven velger partner på hvert hull',
    pitch:
      'Dere bytter på å være ulv. Ulven velger partner på hvert hull eller spiller alene mot resten. For 3–5 spillere.',
    choose: 'Velg Wolf',
  },
  bingo_bango_bongo: {
    line: 'Tre poeng å hente på hvert hull',
    pitch:
      'Først på green, nærmest hullet og først i hull gir ett poeng hver. Her vinner ikke bare den som slår lengst. For 2–4 spillere.',
    choose: 'Velg Bingo Bango Bongo',
  },
  skins: {
    line: 'Hvert hull er en pott å vinne',
    pitch:
      'Vinner du et hull alene, tar du potten. Blir hullet delt, går potten videre til neste hull.',
    choose: 'Velg skins',
  },
  nassau: {
    line: 'Første ni, siste ni og hele runden',
    pitch:
      'Én runde med tre oppgjør: de første ni hullene, de siste ni og alle 18 samlet. Taper du det første, kan du ta det igjen.',
    choose: 'Velg Nassau',
  },
  solo_strokeplay: {
    line: 'Alle slagene teller, færrest vinner',
    pitch: 'Vanlig slagspill. Du teller alle slagene dine, og færrest netto slag vinner.',
    choose: 'Velg slagspill',
  },
  patsome: {
    line: 'Tre lagformer, seks hull av hver',
    pitch:
      'Dere er to på lag og spiller best ball, greensome og foursomes i samme runde, seks hull av hver.',
    choose: 'Velg patsome',
  },
  texas_scramble: {
    line: 'Alle slår, laget velger det beste slaget',
    pitch:
      'Laget spiller én ball. Alle slår, dere velger det beste slaget og slår derfra igjen. Lag på 2, 3 eller 4.',
    choose: 'Velg Texas scramble',
  },
  ambrose: {
    line: 'Scramble der lagets handicap jevner ut',
    pitch:
      'Alle slår, og laget spiller videre fra det beste slaget. Lagets handicap jevner ut forskjellen mellom sterke og svake lag.',
    choose: 'Velg Ambrose',
  },
  florida_scramble: {
    line: 'Den som slo det valgte slaget, står over',
    pitch:
      'Som Texas scramble, men den som slo det valgte slaget, står over neste slag. Lag på 3 eller 4.',
    choose: 'Velg Florida scramble',
  },
  shamble: {
    line: 'Beste utslag, så egen ball inn',
    pitch:
      'Alle slår ut, og laget velger det beste utslaget. Derfra spiller hver sin egen ball inn, og de laveste scorene teller.',
    choose: 'Velg shamble',
  },
  mini_cup: {
    line: 'To semifinaler, så finale og bronsefinale',
    pitch:
      'Fire spillere møtes to og to på de første ni hullene. Vinnerne spiller finale på de siste ni, og de to andre spiller om bronse.',
    choose: 'Velg sluttspill',
  },
  mixed_round: {
    line: 'Dere bytter lag, poengene er dine egne',
    pitch:
      'Fire spillere bytter lag og spill i løpet av runden. Dere spiller sammen på noen hull og mot hverandre på andre, og hver spiller samler egne poeng.',
    choose: 'Velg byttelag',
  },
};

/** De to spørsmålene (`formatGuide.helper`), de samme som på /spillformater. */
export const HELPER_TEXT = {
  levelLegend: 'Hvor jevne er dere?',
  goalLegend: 'Hva vil dere ha ut av dagen?',
  levels: { even: 'Ganske like', uneven: 'Veldig ulike' } satisfies Record<Level, string>,
  goals: { compete: 'Konkurranse', team: 'Lagfølelse', stakes: 'Litt på spill' } satisfies Record<Goal, string>,
  resultKicker: 'Dere bør prøve',
} as const;

/**
 * Hvorfor forslaget passer (`formatGuide.helper.why.<slug>`). Bare formatene
 * `recommendFormatForCount` kan foreslå og appen har; for de andre står kortets
 * egen setning.
 */
export const HELPER_WHY: Partial<Record<AppGameMode, string>> = {
  stableford:
    'Du får poeng på hvert hull ut fra handicapet ditt, og et dårlig hull koster bare det ene hullet. Da kan alle vinne.',
  singles_matchplay:
    'Én mot én, hull for hull. Når dere er like gode, blir det jevnt helt inn på siste green.',
  best_ball:
    'Dere spiller i par, og den beste scoren på hvert hull teller for laget. Bommer du, kan makkeren redde hullet.',
  wolf: 'Ulven velger makker på hvert hull eller går alene mot resten. Det blir mye snakk og litt bløff.',
  bingo_bango_bongo:
    'Poeng for første ball på green, nærmest flagget og første i hullet. Også den som er ny, kan ta poeng på hvert hull.',
  nassau: 'Tre oppgjør i ett: første ni, siste ni og hele runden. Taper du starten, kan du fortsatt vinne resten.',
  solo_strokeplay:
    'Hvert slag teller, og den med færrest slag vinner. Spiller dere på samme nivå, er det den enkleste måten å kåre en vinner på.',
  texas_scramble: 'Alle er med på hvert slag, så nybegynnere og proffer har like mye moro. Perfekt for firmagolf.',
};

