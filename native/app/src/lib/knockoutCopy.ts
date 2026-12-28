// #3199: ordene på sidene for et helt sluttspill som bare appen har. Setningene om
// matchene deler nettet og appen: `miniCup.list` i `miniCupCopy.ts`.
import { seatName, type KnockoutListOptions } from '../../../../lib/knockout/listText';
import type { KnockoutSize } from '../../../../lib/knockout/setup';
import type { KnockoutView } from '../../../../lib/knockout/view';
import { KNOCKOUT_NAME_MAX } from '../../../../lib/moderation/textLimits';
import { playerShortName } from '../../../../lib/names/playerName';
import type { KnockoutFailure, SetUpRound2Answer } from '../data/knockout';
import { formatWeekdayNumeric, formatStubClock } from './homeDates';
import { BOARD_COMMON_TEXT } from './boardCopy';
import type { OpenSeat } from './knockoutRound2';
import { miniCupT } from './miniCupCopy';
import { OFFLINE_NOTE } from './rosterCopy';
import { WEB_LINK_TEXT } from './webLink';

export const KNOCKOUT_TEXT = {
  kicker: 'Sluttspill',
  loading: 'Henter sluttspillet …',
  retry: 'Prøv igjen',
  loadingList: 'Henter lista …',
  seeAll: 'Se hele sluttspillet',
  /** Tavla til en ball du ikke spiller i. */
  notInBall: 'Du spiller ikke i denne ballen. Alle matchene står på siden for sluttspillet.',
  setUpRound2: 'Sett opp runde 2',
  decide: 'Avgjør matchen',
  deciding: 'Lagrer …',
  open: 'Åpen',
  notOpen: 'Matchen kan ikke avgjøres nå.',
  notUpdated: 'Valget er lagret, men historikken viser fortsatt det gamle resultatet. Trykk en gang til for å prøve igjen.',
} as const;

/** «Sett opp runde 2» (tegningen). */
export const ROUND_2_TEXT = {
  sub: 'Resultatet fra runde 1 avgjør hvem som møtes.',
  whenAndWhere: 'Når og hvor',
  day: 'Dag',
  chooseDay: 'Velg dag',
  time: 'Ball 1 starter',
  chooseTime: 'Velg tid',
  interval: 'Mellom ballene',
  minutes: (n: number) => `${n} minutter`,
  course: 'Bane',
  chooseCourse: 'Velg bane',
  tee: 'Tee',
  chooseTee: 'Velg tee',
  chooseCourseFirst: 'Velg bane først',
  locks: 'Resultatet fra runde 1 låses.',
  submitting: 'Setter opp …',
  notNow: 'Runde 2 kan ikke settes opp nå.',
  isSetUp: 'Runde 2 er satt opp.',
  choosePlayer: 'Velg en annen spiller',
  search: 'Søk etter navn',
  searchCourse: 'Søk etter bane',
  noMatch: 'Ingen treff.',
  listFailed: 'Fikk ikke hentet lista.',
  addGuest: 'Legg til gjest',
  hcp: (hcp: string) => `HCP ${hcp}`,
  choose: (name: string) => `Velg ${name}`,
} as const;

/** «Spilleren får plassen til nr. 3 i ball B og møter Cato.» */
export function takesSeatText({ seat, opponent }: OpenSeat, nameOf: (userId: string) => string): string {
  const name = (s: typeof opponent) => seatName(s, { t: miniCupT, nameOf });
  return `Spilleren får plassen til ${name(seat)} og møter ${name(opponent)}.`;
}

/** «I ball 2 er alle gjester. …» på siden for sluttspillet, rett etter at runden er satt opp. */
export function guestOnlyText(balls: readonly number[]): string {
  const where = [balls.slice(0, -1).join(', '), balls.at(-1)].filter(Boolean).join(' og ');
  return `I ball ${where} er alle gjester, så ingen kan føre slag der. Du avgjør matchene selv når ballen har startet.`;
}

/** Fornavnet, eller hele navnet når to i sluttspillet heter det samme. */
export function knockoutNames({ players }: Pick<KnockoutView, 'players'>): (userId: string) => string {
  return (userId) => {
    const others = Object.entries(players)
      .filter(([id]) => id !== userId)
      .map(([, player]) => player.name);
    return playerShortName(players[userId], others) ?? BOARD_COMMON_TEXT.unknownPlayer;
  };
}

/** «søndag 10.10» og «09:20», på rundens egen klokke. */
export const knockoutWhen: KnockoutListOptions['when'] = (teeOffAt, timeZone) => {
  const day = formatWeekdayNumeric(teeOffAt, timeZone);
  const clock = formatStubClock(teeOffAt, timeZone);
  return day === null || clock === null ? null : { day, clock: clock.replace('kl. ', '') };
};

/** Appens egne grunner, og det som gjelder alle sidene. `null`: siden har sine egne ord. */
function commonFailure(reason: KnockoutFailure): string | null {
  switch (reason) {
    case 'offline':
      return OFFLINE_NOTE;
    case 'network':
      return 'Fikk ikke svar. Sjekk nettet og prøv igjen.';
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    case 'not_found':
      return 'Fant ikke sluttspillet.';
    default:
      return null;
  }
}

export const knockoutLoadFailure = (reason: KnockoutFailure): string =>
  commonFailure(reason) ?? 'Fikk ikke hentet sluttspillet.';

export function decideFailure(reason: KnockoutFailure): string {
  switch (reason) {
    case 'not_organiser':
      return 'Bare arrangøren kan avgjøre matchen.';
    case 'not_started':
      return 'Ballen har ikke startet ennå.';
    case 'next_round_exists':
      return 'Runde 2 er satt opp, så matchen kan ikke endres.';
    case 'match_not_ready':
      return 'Spillerne i matchen er ikke klare ennå.';
    case 'match_decided':
      return 'Matchen er avgjort på banen.';
    case 'not_in_match':
    case 'changed':
      return 'Matchen er endret siden du åpnet siden. Se over valget og prøv igjen.';
    default:
      return commonFailure(reason) ?? 'Valget ble ikke lagret. Prøv igjen.';
  }
}

/** Hvorfor sluttspillet ikke ble laget. */
export function createKnockoutFailure({
  reason,
  names,
  size,
}: {
  reason: KnockoutFailure;
  /** Navnene på dem avslaget gjelder. */
  names: readonly string[];
  size: KnockoutSize;
}): string {
  switch (reason) {
    case 'size_not_allowed':
      return `Sluttspill for ${size} kan ikke lages akkurat nå. Prøv igjen senere.`;
    // Sier aldri hvorfor: grunnen er spillerens egen sak.
    case 'player_not_allowed':
      return names.length > 0
        ? `Du kan ikke legge til ${names.join(' og ')}. Velg en annen spiller.`
        : 'Du kan ikke legge til en av spillerne. Velg en annen.';
    case 'only_guests':
      return 'I en av ballene er alle gjester, så ingen kan føre slag der. Bytt to navn i trekningen.';
    case 'tee_off_in_past':
      return 'Tiden har passert. Velg en ny.';
    case 'tee_unavailable':
      return 'Teen kan ikke brukes lenger. Velg en annen.';
    case 'text_too_long':
      return `Navnet er for langt. Bruk høyst ${KNOCKOUT_NAME_MAX} tegn.`;
    case 'blocked_word':
      return 'Navnet har et ord som ikke er lov i Tørny. Velg et annet.';
    // Forrige forsøk kom fram, men svaret ble borte.
    case 'other_setup':
      return 'Sluttspillet ble laget første gang du trykket, med valgene du hadde da. Du finner det på Hjem.';
    default:
      return commonFailure(reason) ?? 'Sluttspillet ble ikke laget. Prøv igjen.';
  }
}

export function round2Failure(
  answer: Extract<SetUpRound2Answer, { ok: false }>,
  nameOf: (userId: string) => string,
): string {
  const names = answer.userIds.map(nameOf).join(' og ');
  switch (answer.reason) {
    case 'not_organiser':
      return 'Bare arrangøren kan sette opp runde 2.';
    // Sier aldri hvorfor: grunnen er spillerens egen sak.
    case 'pick_another':
      return 'Én eller flere kan ikke bli med. Velg en annen på plassen.';
    case 'player_not_allowed':
      return `Du kan ikke legge til ${names}. Velg en annen spiller.`;
    case 'player_twice':
      return 'En spiller står på to plasser. Velg en annen på en av dem.';
    case 'tee_off_in_past':
      return 'Tiden har passert. Velg en ny.';
    case 'tee_unavailable':
      return 'Teen kan ikke brukes lenger. Velg en annen.';
    case 'round1_not_done':
      return 'Runde 1 er ikke ferdig ennå.';
    case 'round_exists':
      return 'Runde 2 er alt satt opp.';
    case 'ball_deleted':
      return 'En ball i runde 1 er slettet, så runde 2 kan ikke settes opp.';
    case 'changed':
      return 'Resultatet fra runde 1 er endret. Se over ballene og prøv igjen.';
    default:
      return commonFailure(answer.reason) ?? 'Runde 2 ble ikke satt opp. Prøv igjen.';
  }
}
