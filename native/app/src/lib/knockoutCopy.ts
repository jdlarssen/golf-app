// #3199: ordene på sidene for et helt sluttspill som bare appen har. Setningene om
// matchene deler nettet og appen: `miniCup.list` i `miniCupCopy.ts`.
import type { KnockoutListOptions } from '../../../../lib/knockout/listText';
import type { KnockoutView } from '../../../../lib/knockout/view';
import { playerShortName } from '../../../../lib/names/playerName';
import type { KnockoutFailure } from '../data/knockout';
import { formatWeekdayNumeric, formatStubClock } from './homeDates';
import { BOARD_COMMON_TEXT } from './boardCopy';
import { OFFLINE_NOTE } from './rosterCopy';
import { WEB_LINK_TEXT } from './webLink';

export const KNOCKOUT_TEXT = {
  kicker: 'Sluttspill',
  loading: 'Henter sluttspillet …',
  retry: 'Prøv igjen',
  seeAll: 'Se hele sluttspillet',
  setUpRound2: 'Sett opp runde 2',
  decide: 'Avgjør matchen',
  deciding: 'Lagrer …',
  open: 'Åpen',
  notOpen: 'Matchen kan ikke avgjøres nå.',
  notUpdated: 'Valget er lagret, men historikken viser fortsatt det gamle resultatet. Trykk en gang til for å prøve igjen.',
} as const;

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
