// #3199: ordene i veiviseren når Sluttspill er for åtte eller seksten. Nettet lager
// bare for fire, så tekstene bor bare her. For fire: `MINI_CUP_SETUP_TEXT`.
import type { KnockoutPlayers } from '../../../../lib/knockout/playerCounts';
import type { KnockoutDraw, KnockoutRound2For, KnockoutSize } from '../../../../lib/knockout/setup';
import { ballLabel } from '../../../../lib/knockout/roundPlan';
import type { FormatGuide } from './formatGuideCopy';
import { formatStubClock, formatWeekdayDayMonth } from './homeDates';
import type { DrawWay } from './knockoutSetup';

const NB = '\u00a0';

/** «Antall spillere» i formatsteget, og linjene som følger størrelsen. */
export const PLAYER_COUNT_CHOICE = {
  label: 'Antall spillere',
  hints: {
    4: 'Én ball og én runde på 18 hull.',
    8: 'To baller i runde 1. Runde 2 settes opp når runde 1 er ferdig.',
    16: 'Fire baller i runde 1. Runde 2 settes opp når runde 1 er ferdig.',
  } satisfies Record<KnockoutPlayers, string>,
  /** Hentingen av størrelsene feilet. Fire går uansett. */
  sizesFailed: 'Fikk ikke hentet hvor mange dere kan være. Sjekk nettet og prøv igjen.',
  /** Det samme, når lista står åpen for åtte eller seksten og Sluttspill mangler i den. */
  sizeFailed: (size: KnockoutSize) => `Fikk ikke hentet Sluttspill for ${size}. Sjekk nettet og prøv igjen.`,
  /** Under «Sluttspill», i stedet for linja om semifinalene. */
  line: 'To runder på 18 hull',
  pitch: 'I runde 1 spiller dere matcher fire og fire. De beste går videre og spiller om seieren i runde 2.',
  /** Egne punkter i regelteksten, bare for størrelsene som er slått på. */
  rules: {
    8: 'Er dere åtte, spiller dere to runder på 18 hull, med to baller i runde 1.',
    16: 'Er dere seksten, spiller dere to runder på 18 hull, med fire baller i runde 1.',
  } satisfies Record<KnockoutSize, string>,
} as const;

/** «Regler» på siden for en ball i et sluttspill for åtte eller seksten. */
export const KNOCKOUT_BALL_GUIDE: FormatGuide = {
  summary: PLAYER_COUNT_CHOICE.pitch,
  points: [
    'Dere spiller to runder på 18 hull. Runde 2 settes opp når runde 1 er ferdig.',
    'Hver match spilles hull for hull. Færrest slag vinner hullet, og slagene du får på handicap er med.',
    'Ender en match likt, vinner den som vant et hull sist. Arrangøren kan la færrest slag avgjøre i stedet.',
  ],
};

/** `null` når antallet stemmer. Appen skifter aldri størrelse selv. */
export function wrongCountText(players: KnockoutPlayers, count: number): string | null {
  if (count === players) return null;
  return count > players
    ? `Sluttspill for ${players} har ikke plass til ${count} spillere.`
    : `Sluttspill for ${players} trenger ${players} spillere.`;
}

export const DRAW_TEXT = {
  next: 'Neste: trekningen',
  title: 'Trekningen',
  again: 'Trekk på nytt',
  cancel: 'Avbryt',
  tapTwo: 'Trykk på to navn for å bytte dem.',
  tapOther: (name: string) => `Trykk på den som skal bytte plass med ${name}.`,
  ball: (ball: number) => `Ball ${ballLabel(1, ball)}`,
  meets: (name: string, opponent: string, ball: number) => `${name}, møter ${opponent} i ball ${ballLabel(1, ball)}`,
  choices: 'Slik spiller dere',
  way: 'Hvem møter hvem',
  ways: {
    random: { title: 'Trekk tilfeldig', hint: 'Appen trekker hvem som møtes.' },
    handicap: { title: 'Etter handicap', hint: 'Den med lavest handicap møter den med høyest.' },
  } satisfies Record<DrawWay, { title: string; hint: string }>,
  handicapMissing: 'Noen mangler handicap.',
  swapped: 'Byttet selv',
  tie: 'Ved likt',
  round2: 'Runde 2',
  interval: 'Mellom ballene',
  minutes: (n: number) => `${n} minutter`,
  allowance: 'Andel av handicap',
  percent: (n: number) => `${n}${NB}%`,
} as const;

/** «Runde 2» på trekningen og på «Klar?». */
export function round2ForText(size: KnockoutSize): Record<KnockoutRound2For, { title: string; hint: string }> {
  return {
    all: { title: 'Alle, om hver sin plass', hint: 'Alle spiller begge rundene.' },
    top_four: {
      title: 'Bare de fire beste',
      hint:
        size === 8
          ? `De fire andre er ferdige etter runde 1 og deler 5.${NB}plass.`
          : `De tolv andre er ferdige etter runde 1 og deler 5., 9. eller 13.${NB}plass.`,
    },
  };
}

/** Radene som er egne for åtte og seksten på «Klar?». */
export const KNOCKOUT_READY_TEXT = {
  draw: 'Trekningen',
  drawn: { random: 'Trukket tilfeldig', handicap: 'Etter handicap', manual: 'Byttet selv' } satisfies Record<KnockoutDraw, string>,
  round1: 'Runde 1',
  round2: 'Runde 2',
  note: 'To runder. Runde 2 settes opp når runde 1 er ferdig.',
} as const;

/** «lørdag 9. oktober», og når den første og den siste ballen går ut. */
export function round1Text(day: Date, teeOffs: readonly string[]): string {
  const weekday = formatWeekdayDayMonth(day);
  const clock = (at: string | undefined) => (formatStubClock(at ?? null) ?? '').replace('kl. ', '');
  return [
    weekday.charAt(0).toLowerCase() + weekday.slice(1),
    `første start ${clock(teeOffs[0])}`,
    `siste start ${clock(teeOffs.at(-1))}`,
  ].join('\n');
}

/** I runde 1 må hver ball ha én som kan føre slag. */
export function guestBallText(balls: readonly number[]): string {
  const names = balls.map((ball) => ballLabel(1, ball));
  const where = [names.slice(0, -1).join(', '), names.at(-1)].filter(Boolean).join(' og ');
  return `I ball ${where} er alle gjester, så ingen kan føre slag der. Bytt to navn.`;
}
