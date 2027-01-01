// native/app/src/lib/guestCopy.ts
// #3097: ordene for «+ Gjest» og «E-post» i appen.
//
// Det meste er speilet ordrett fra nettets `messages/no.json`: skjemaet fra
// `game.players.guestForm`, feiltekstene fra `game.players.errorMessages`,
// kortene og hinten fra `wizard.sections.players.grid`, e-postfeltet fra
// `wizard.sections.players.email` og sperren fra
// `wizard.ready.checklist.playersGuestsOnly`. `guestCopy.test.ts` krever tegn for
// tegn likhet, så en endring på nettet gjør CI rød til appen følger etter.
//
// App-egne er de få setningene nettet ikke har: e-posthinten uten «utkast»
// (appen lagrer ingen utkast), og feilene bare en rute kan gi.
import type { AddGuestRowsFailure, CreateGuestFailure } from '../data/guests';
import type { GuestOnlyGroups } from '../../../../lib/games/guestOnlyRoster';
import { formatNameList } from './display';
import { GAME_LOCKED, OFFLINE_NOTE } from './rosterCopy';
import { WEB_LINK_TEXT } from './webLink';

/** Det gjesten må få vite av arrangøren. Likt i et spill og i en cup (`GUEST_TEXT`). */
export const GUEST_AI_NOTE =
  'Navnet på gjesten kan stå i rundereferatet og Kavalkaden, som AI-en Claude fra Anthropic skriver.';

/** «Legg til gjest»-skjemaet, ordrett fra `game.players.guestForm`. */
export const GUEST_FORM = {
  sectionHeading: 'Legg til gjest',
  hint: `Gjesten trenger ikke konto. Du oppgir navn og handicap, og markøren i flighten fører scoren. ${GUEST_AI_NOTE}`,
  nameLabel: 'Navn',
  namePlaceholder: 'Navn på gjesten',
  hcpLabel: 'Handicap',
  hcpPlaceholder: 'F.eks. 18,4 (+2 for plusshandicap)',
  teeLabel: 'Tee-kategori',
  teeMens: 'Herre',
  teeLadies: 'Dame',
  teeJuniors: 'Junior',
  submitButton: 'Legg til gjest',
  submitPending: 'Legger til …',
  sameName: 'Det er alt en {name} her. Legg til etternavn, så ser dere forskjell.',
  sameFullName: 'Det er alt en {name} her. Skriv navnet litt annerledes, så ser dere forskjell.',
} as const;

/** En gjest er skrevet, men ikke lagt til (#3174). Samme setning i runden, cupen og på nettet. */
export const GUEST_NOT_ADDED = `Trykk «${GUEST_FORM.submitButton}» først, eller tøm feltene.`;

/** Lista over skjemaet (#3174). App-egen til nettsiden får den samme. */
export const EARLIER_GUESTS_HEADING = 'Gjester fra før';

/** De stiplede kortene og linja under, fra `wizard.sections.players.grid`. */
export const PLAYER_GRID = {
  guest: 'Gjest',
  email: 'E-post',
  hint: 'Gjester får et navn og et handicap, uten konto. Med e-post sender vi en invitasjon.',
} as const;

/** Merket på en gjest i lista (`GuestBadge` på nettet). */
export const GUEST_BADGE = PLAYER_GRID.guest;

/** «Inviter på e-post», fra `wizard.sections.players.email`. */
export const INVITE_EMAIL = {
  legend: 'Inviter på e-post',
  // App-eget: nettets hint sier også at et utkast ikke tar med adressene, og
  // appen lagrer ingen utkast.
  hint: 'Invitasjonen går ut når du publiserer spillet.',
  label: 'E-post',
  add: 'Legg til',
  listLegend: 'Inviteres på e-post',
  noRoom: 'Ikke plass',
  invalid: 'Det ser ikke ut som en e-postadresse. Rett den, eller tøm feltet.',
  noRoomLeft: 'Det er ikke plass til flere. Tøm feltet for å gå videre.',
  noRoomDescription: 'Formatet har ikke plass til alle. Adressene merket «Ikke plass» sendes ikke.',
  removeAria: (email: string) => `Fjern ${email} fra invitasjonene`,
} as const;

/** Sperren på siste steg, fra `wizard.ready.checklist.playersGuestsOnly`. */
export const GUESTS_ONLY_NOTE =
  'Bare gjester. Gjester kan ikke logge inn, så ingen kan føre slag. Bli med selv, eller legg til en spiller med konto.';

/** #3174: et lag eller en flight har bare gjester (`wizard.ready.checklist.guestTeams` og `guestFlights`). Et varsel, ingen sperre. */
export function guestGroupsNote({ unit, numbers }: GuestOnlyGroups): string {
  const which = formatNameList(numbers.map(String));
  const one = numbers.length === 1;
  if (unit === 'flight') {
    return `Flight ${which} har bare gjester. Ingen kan føre slag for dem. Flytt noen med konto ${one ? 'dit' : 'til hver flight'}.`;
  }
  return `Lag ${which} har bare gjester. Ingen kan føre slag for ${one ? 'laget. Bytt inn en spiller' : 'lagene. Bytt inn spillere'} med konto.`;
}

/** Hvorfor gjesten ikke ble laget, som én setning. */
export function describeCreateGuestFailure(reason: CreateGuestFailure): string {
  switch (reason) {
    // Ordrett fra `game.players.errorMessages`.
    case 'guest_invalid_name':
      return 'Gjesten trenger et navn (maks 60 tegn).';
    case 'blocked_word':
      return 'Navnet har et ord som ikke er lov i Tørny. Velg et annet.';
    case 'guest_invalid_hcp':
      return 'Handicapet må være et tall mellom 0 og 54. Plusshandicap tastes med + foran.';
    case 'guest_invalid_tee':
      return 'Velg tee-kategori for gjesten.';
    case 'guest_auth_create_failed':
      return 'Klarte ikke å opprette gjesten. Prøv igjen.';
    // App-egne: tilstand på telefonen, og taket på ruta.
    case 'offline':
    case 'network':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    case 'rate_limited':
      return 'Mange gjester på kort tid. Vent et minutt og prøv igjen.';
  }
}

/** #3199: `not_guest`. Svaret er det samme når oppslaget av gjesten feiler, derfor «trolig». */
export const guestHasAccount = (name: string) => `${name} har trolig fått egen konto.`;

/** Hvorfor gjesten ikke kom inn i runden under «Styr spillere». */
export function describeAddGuestRowsFailure(reason: AddGuestRowsFailure, name = 'Gjesten'): string {
  switch (reason) {
    case 'offline':
    case 'network':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    case 'game_locked':
      return GAME_LOCKED;
    // Ordrett fra `game.players.errorMessages.cup_roster_locked`.
    case 'cup_roster_locked':
      return 'Runden hører til en cup. Spillere bytter du der du styrer cupen, før runden starter.';
    // Samme setning som «Legg til spiller» gir når formatet er fullt.
    case 'game_full':
      return 'Formatet har ikke plass til flere spillere.';
    case 'not_guest':
      return `${guestHasAccount(name)} Legg til personen som spiller.`;
    // Ordrett fra `game.players.errorMessages.guest_roster_insert_failed`.
    case 'invalid_body':
    case 'forbidden':
    case 'foreign_guest':
    case 'not_found':
    case 'db_players':
      return 'Gjesten ble ikke lagt til i spillet. Prøv igjen.';
  }
}
