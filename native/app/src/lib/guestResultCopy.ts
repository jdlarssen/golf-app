// native/app/src/lib/guestResultCopy.ts
// #3138: ordene for «Send resultatet til gjesten» i appen.
//
// Alt nettet har, er speilet ordrett fra `messages/no.json`: seksjonen fra
// `game.players.guestClaim`, kvitteringen fra `game.players.statusMessages`
// og feiltekstene fra `game.players.errorMessages`. `guestResultCopy.test.ts`
// krever tegn for tegn likhet, så en endring på nettet gjør CI rød til appen
// følger etter.
//
// App-egne er bare tilstandene på telefonen (uten nett, uten innlogging).
import type { SendGuestResultFailure } from '../data/guestResult';
import { OFFLINE_NOTE } from './rosterCopy';
import { WEB_LINK_TEXT } from './webLink';

/** Seksjonen, ordrett fra `game.players.guestClaim`. */
export const GUEST_RESULT = {
  section: 'Send resultatet til gjesten',
  hint: 'Skriv inn gjestens e-postadresse, så sender vi resultatet. Gjesten logger inn og tar over kontoen med runden på plass.',
  emailPlaceholder: 'gjestens@epost.no',
  emailAriaLabel: 'Gjestens e-postadresse',
  sendButton: 'Send resultatet',
  resendButton: 'Send på nytt',
  sendPending: 'Sender …',
} as const;

/** «Sendt til …» under gjestens navn (`guestClaim.sentTo`). */
export function guestResultSentTo(email: string): string {
  return `Sendt til ${email}. Gjesten har ikke logget inn ennå.`;
}

/** Kvitteringen etter en sending (`statusMessages.guest_claim_sent`). */
export function guestResultReceipt(email: string): string {
  return `Resultatet er sendt til ${email}. Gjesten logger inn med den adressen og tar over kontoen.`;
}

/** Kontoen er klar, men e-posten gikk ikke ut (`errorMessages.guest_claim_mail_failed`). */
export function guestResultMailFailed(email: string): string {
  return `Kontoen er klar, men e-posten kom ikke ut. Gjesten kan logge inn med ${email} likevel, eller du kan sende på nytt.`;
}

/** Hvorfor resultatet ikke ble sendt, som én setning. */
export function describeSendGuestResultFailure(reason: SendGuestResultFailure, guestName: string): string {
  switch (reason) {
    // Ordrett fra `game.players.errorMessages`.
    case 'guest_claim_not_finished':
      return 'Resultatet kan først sendes når spillet er avsluttet.';
    case 'guest_claim_invalid_email':
      return 'Skriv inn en gyldig e-postadresse for gjesten.';
    case 'guest_claim_not_guest':
    case 'forbidden':
      return 'Denne spilleren er ikke en gjest i dette spillet.';
    case 'guest_claim_not_maker':
      return `Bare arrangøren som la til ${guestName}, kan sende resultatet.`;
    case 'guest_email_taken':
      return 'E-posten har allerede en Tørny-konto. Resultatet kan ikke flyttes dit.';
    case 'disposable_email':
      return 'Den e-postadressen ser ut som en engangsadresse. Be om en vanlig e-post.';
    case 'not_found':
      return 'Fant ikke spillet.';
    case 'rate_limited':
      return 'Mange e-poster på kort tid. Vent et minutt og prøv igjen.';
    case 'invalid_body':
    case 'guest_claim_failed':
      return 'Noe gikk galt med sendingen. Prøv igjen.';
    // App-egne: tilstand på telefonen.
    case 'offline':
    case 'network':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
  }
}
