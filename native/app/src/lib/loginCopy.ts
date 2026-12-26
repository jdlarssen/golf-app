// native/app/src/lib/loginCopy.ts
// Native #1954 (P1b): tekstene og tallet bak den skjulte passord-inngangen.
//
// Inngangen finnes for App Review (#1284/#1909): Apples reviewere kan ikke
// motta engangskodene våre på mail, og App Store Connect vil ha et
// brukernavn/passord-par. Bare review-kontoen HAR passord; alle andre får
// `invalid_credentials` fra Supabase uansett hva de taster.
//
// Samme arbeidsdeling som resten av `lib/*Copy.ts`: skjermen viser, teksten
// bor her. Én feilmelding uansett årsak er en del av sikkerhetsmodellen (se
// `docs/native/app-store-review-konto.md` §Sikkerhetsmodellen): ukjent adresse,
// konto uten passord og feil passord skal ikke kunne skilles fra hverandre.
//
// #1977: kode-innlogging har fått samme behandling. Fram til da satte skjermen
// `err.message` rått, så første skjerm i appen — den Apples anmelder ser først
// — svarte på engelsk fra GoTrue: «One of email or phone must be set», «Email
// address "…" is invalid», «email rate limit exceeded». Passord-inngangen
// under gjorde det riktig hele tiden; den er unntaket som ble regelen.
//
// #2216: appen ber om koden gjennom nettsidens rute (`data/loginCode.ts`), med
// nettsidens sperrer. Ruta svarer med en kode, ikke en GoTrue-tekst, så bare
// verify-steget klassifiseres her ({@link classifyVerifyError}). Kodene fra
// ruta har fått webbens setninger, unntatt `user_not_found`: den betyr nå
// «ingen konto, og nye kontoer er skrudd av», og appen sier det rett ut i
// stedet for å be om en admin spilleren ikke har.
import type { SendLoginCodeError } from '../../../../lib/auth/loginCodeErrors';
import { isNetworkFailureMessage } from '../data/timedFetch';
import type { AppLink } from './appLinkUrl';
import { FRIEND_LINK_TEXT } from './friendsCopy';
import { INVITATION_LINK_TEXT } from './invitationLinkCopy';
import { LEAGUE_JOIN_TEXT } from './leagueCopy';
import { OFFLINE_NOTE } from './rosterCopy';
import { SETUP_APP_TEXT } from './cupSetupCopy';
import { ROUND_INVITE_TEXT } from './roundInviteCopy';

/**
 * Hvor lenge overskriften må holdes inne før passordfeltet vises.
 *
 * Lengre enn RN-standarden (500 ms) med vilje: et vanlig trykk, eller en
 * tommel som hviler på skjermen mens spilleren leser, skal ikke åpne noe.
 */
export const REVEAL_PASSWORD_LOGIN_MS = 1_500;

/**
 * Navnet appen faller tilbake på når den ikke kjenner sitt eget.
 *
 * Brukes to steder, begge med `Constants.expoConfig?.name` foran seg:
 * login-overskriften og hjem-headeren (#1975). Butikk-varianten setter `name`
 * til «Tørny», dev-varianten til «Tørny Dev» — ingen av dem skal stå hardkodet
 * i en skjerm.
 */
export const APP_NAME_FALLBACK = 'Tørny';

/**
 * Kode-steget (#2216, åtte ruter og «Ny kode om 0:42») har ett hjem sammen med
 * nettsiden: `lib/auth/otpResend.ts` (#2349). Tallene speiler
 * Supabase-innstillingen (kodelengden og minuttet før samme adresse får ny
 * kode) og styrer bare visningen. Re-eksportert under appens gamle navn, så
 * `Login.tsx` står urørt.
 */
export { OTP_LENGTH, OTP_RESEND_SECONDS as RESEND_SECONDS, resendWaitSeconds, formatResendCountdown as formatCountdown, maskSentToEmail } from '../../../../lib/auth/otpResend';

export const LOGIN_TEXT = {
  // #3042 K7-10: lenka nederst på innloggingen. Apple vil at personvern-
  // erklæringen skal nås før innlogging (5.1.1). Ordet er det samme som raden
  // i «Personvern og konto» (`PROFILE_TEXT.privacyRow`).
  privacyLink: 'Personvernerklæringen',
  // --- Innloggingen etter designet (#2216, «Innlogging»-forslaget, #2349) ---
  // Ordlyden er designets, og nettsiden har den samme (`loginCopy.test.ts`
  // låser dem mot hverandre).
  /** Taglinen i båndet på steg 1, med «par» i gull. */
  taglinePre: 'Fyr opp golfturneringen på et ',
  taglineGold: 'par',
  taglinePost: ' minutter',
  stepOneKicker: 'Steg 1 av 2',
  stepTwoKicker: 'Steg 2 av 2',
  emailLabel: 'E-postadresse',
  sendButton: 'Send meg kode',
  sendPending: 'Sender …',
  codeHeading: 'Skriv inn koden fra e-posten',
  /** «Vi sendte den til <adressen>. Feil adresse?» — adressen settes inn mellom. */
  sentToPrefix: 'Vi sendte den til ',
  sentToSuffix: '.',
  changeEmail: 'Feil adresse?',
  /** Skjermleser-etiketten på kodefeltet, som webbens `codeLabel`. */
  codeLabel: 'Kode',
  codeHint: 'Koden har åtte siffer. På iPhone kan du trykke på koden over tastaturet.',
  verifyButton: 'Logg inn',
  verifyPending: 'Sjekker …',
  noMailTitle: 'Kom ikke e-posten?',
  spamHint: 'Se i søppelposten. Den kommer fra Tørny og kan ta et par minutter.',
  resendInPrefix: 'Ny kode om ',
  resendButton: 'Send ny kode',
  resendPending: 'Sender …',

  passwordLabel: 'Passord',
  passwordButton: 'Logg inn med passord',
  passwordPending: 'Logger inn …',
  // Aldri Supabases egen tekst her — den skiller mellom årsakene.
  passwordFailed: 'Feil e-post eller passord.',
  // Appen sjekker selv før den spør serveren (#1977). Webben har `required`
  // på feltet, så det tomme tilfellet når aldri serveren der. «e-post» er
  // skjermens eget ord, fra passord-feilen.
  emailRequired: 'Skriv e-posten din først.',
  /** Linja i båndet når en e-post om en runde venter (#2748). */
  roundLinkTitle: 'Logg inn for å åpne runden',
  roundLinkBody: 'Etterpå kommer du rett dit.',
} as const;

/**
 * Hintet under kodefeltet. Triks-setningen om iPhone (koden over tastaturet)
 * hører til iOS; Android får bare første setning (#2560). Nettsiden og iOS har
 * hele {@link LOGIN_TEXT.codeHint}.
 */
const CODE_HINT_ANDROID = 'Koden har åtte siffer.';

export function codeHintFor(os: string): string {
  return os === 'ios' ? LOGIN_TEXT.codeHint : CODE_HINT_ANDROID;
}

/**
 * Linja i båndet når en lenke venter på innloggingen (#2627, #2748): hva som
 * skjer etterpå. Uten navn: det vises ikke før innloggingen. Uttømmende, så en
 * ny lenketype faller på `tsc`.
 */
export function appLinkLoginLine(link: AppLink): { title: string; body: string } {
  switch (link.kind) {
    case 'friend':
      return { title: FRIEND_LINK_TEXT.loginTitle, body: FRIEND_LINK_TEXT.loginBody };
    case 'league':
      return { title: LEAGUE_JOIN_TEXT.loginTitle, body: LEAGUE_JOIN_TEXT.loginBody };
    case 'invitation':
      return { title: INVITATION_LINK_TEXT.loginTitle, body: INVITATION_LINK_TEXT.loginBody };
    case 'round':
      return { title: LOGIN_TEXT.roundLinkTitle, body: LOGIN_TEXT.roundLinkBody };
    case 'roundInvite':
      return { title: ROUND_INVITE_TEXT.loginTitle, body: ROUND_INVITE_TEXT.loginBody };
    case 'cupJoin':
      return { title: SETUP_APP_TEXT.joinLoginTitle, body: SETUP_APP_TEXT.joinLoginBody };
  }
}

/**
 * Feilene innloggingen kan vise (#1977).
 *
 * Nøkkelnavnene er webbens (`messages/no.json` → `auth.errors`), så de to
 * flatene kan sammenlignes rad for rad — og paritetstesten kan slå dem opp
 * direkte. `network` er app-egen: webben har ingen offline-tilstand her, mens
 * appen er offline-først og sier det samme her som overalt ellers.
 *
 * Alle kodene «send meg kode»-ruta kan svare med er med (`SendLoginCodeError`,
 * #2216), pluss de tre fra kode-steget. `link_expired` er fra magic-link-tiden;
 * appen har ingen lenke.
 */
export type LoginErrorCode = SendLoginCodeError | 'verify_rate_limited' | 'code_invalid' | 'code_expired' | 'network';

/** Minimumsformen av en GoTrue-feil — hele `AuthError` trengs ikke. */
export interface LoginErrorLike {
  message?: string | null;
  code?: string | null;
  status?: number;
}

/**
 * GoTrue-feilen fra kode-steget (`verifyOtp`) → kode.
 *
 * Nett-sjekken går først: en forespørsel som aldri kom fram har ingen
 * HTTP-kode, og «failed to fetch» ville ellers blitt lest som feil kode.
 */
export function classifyVerifyError(error: LoginErrorLike): LoginErrorCode {
  const msg = (error.message ?? '').toLowerCase();
  const code = error.code ?? '';

  // Også tidstaket (#1954 D2): et kall som henger, avvises som en nettfeil.
  if (isNetworkFailureMessage(msg)) return 'network';

  // Supabases grense per nett: koden ble aldri sjekket, så den er ikke feil.
  if (code === 'over_request_rate_limit' || error.status === 429) return 'verify_rate_limited';
  // Supabase svarte ikke, eller sviktet: heller ikke da er koden sjekket.
  if (error.status === 0 || (error.status ?? 0) >= 500) return 'unknown';

  // GoTrue svarer likt på en feiltastet og en utløpt kode («Token has
  // expired or is invalid», `otp_expired`). Webben lander derfor på
  // `code_expired` også for en ren tastefeil, og teksten dekker begge
  // tilfellene (#2349). Vi speiler det bevisst: å være smartere enn webben
  // her ville vært et avvik, ikke en forbedring.
  return code === 'otp_expired' || msg.includes('expired') ? 'code_expired' : 'code_invalid';
}

/**
 * Kode → setningen spilleren leser.
 *
 * Uttømmende `switch` uten `default`: legger noen til en kode uten en setning,
 * sier `tsc` fra. Ordlyden er webbens, ord for ord, fra `messages/no.json` →
 * `auth.errors` — paritetstesten sammenligner mot den fila. Unntaket er
 * `user_not_found` (#2216): webben ber om en admin, men den som finner appen i
 * App Store har ingen admin å spørre.
 */
export function describeLoginError(code: LoginErrorCode): string {
  switch (code) {
    case 'rate_limited':
      return 'Du har bedt om mange koder på kort tid. Vent et kvarter og prøv igjen.';
    case 'rate_limited_minute':
      return 'Du kan be om ny kode om ett minutt.';
    case 'rate_limited_quota':
      return 'Vi får ikke sendt flere koder akkurat nå. Prøv igjen senere.';
    case 'verify_rate_limited':
      return 'Mange logger inn akkurat nå. Vent et minutt og prøv igjen. Koden din gjelder fortsatt.';
    case 'user_not_found':
      return 'Det finnes ingen konto med denne e-posten, og akkurat nå kan du ikke lage en ny. Be arrangøren om en invitasjon.';
    case 'invite_expired':
      return 'Invitasjonen din er utløpt. Be arrangøren om å sende en ny.';
    case 'disposable_email':
      return 'Engangs-e-post går ikke. Bruk en vanlig e-postadresse, så er du i gang.';
    case 'code_invalid':
      return 'Feil kode. Sjekk e-posten og prøv igjen.';
    case 'code_expired':
      return 'Koden stemmer ikke, eller den er gått ut. Sjekk at du skrev den riktig. Du kan også be om en ny kode.';
    case 'network':
      return OFFLINE_NOTE;
    case 'unknown':
      return 'Noe gikk galt. Prøv igjen.';
  }
}
