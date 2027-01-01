// Native N3 (#1825): fra typet handlings-utfall til noe spilleren kan lese.
//
// Poenget er at INGEN feil forsvinner. `{ ok: false }` — inkludert 0-rads-
// tilfellet der PostgREST svarte `error == null` — må havne på skjermen, ellers
// er vi tilbake i #667/#704: en skriving som aldri skjedde, meldt som suksess.
import type {
  BingoBangoBongoValidationError,
  BingoBangoBongoWriteError,
  ChoiceWriteFailure,
  WolfChoiceRefusalReason,
  WolfChoiceValidationError,
} from '../data/choices';
// Kun typene: `data/playerActions.ts` og `data/submitCard.ts` drar med seg
// supabase-klienten gjennom `webApi`, og en oversetter-modul skal ikke koble på
// noe av det. `import type` forsvinner i kompileringen, så koden her er
// fortsatt ren tekst.
import type { ActionResult } from '../data/playerActions';
import type { SubmitCardFailure } from '../data/submitCard';
import { GENERIC_DB, OFFLINE_NOTE } from './rosterCopy';
import { WEB_LINK_TEXT } from './webLink';

/** Hvilken skriving på hull-siden som feilet (#2228): slag, putter eller «Angre»/X. */
export type LocalSaveAction = 'strokes' | 'putts' | 'clear' | 'teeShot';

/**
 * Banneret når hull-siden ikke fikk lagret et trykk i den lokale basen
 * (#2228), én setning per handling. Skinna står fast på setet, så «trykk på
 * tallet én gang til» treffer samme spiller. Banneret står til neste skriving
 * som går gjennom.
 */
export const LOCAL_SAVE_FAILED: Record<LocalSaveAction, string> = {
  strokes: 'Fikk ikke lagret scoren. Trykk på tallet én gang til.',
  putts: 'Fikk ikke lagret puttene. Trykk på tallet én gang til.',
  clear: 'Fikk ikke fjernet scoren. Prøv én gang til.',
  // #2580: «Hvem sitt utslag ble brukt?».
  teeShot: 'Fikk ikke lagret utslaget. Trykk på navnet én gang til.',
};

/**
 * Godkjenning og avvisning (#2215: via ruta). Ingen `default`-gren: legger
 * noen en kode til i `ActionFailure`, faller `tsc` på den manglende
 * returverdien.
 */
export function describeFailure(result: ActionResult): string | null {
  if (result.ok) return null;
  switch (result.reason) {
    // Samme nett-linje og samme bygg-mangel som de andre rute-kallene: én
    // årsak, én ordlyd.
    case 'offline':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'no-session':
      return 'Du er ikke logget inn lenger. Logg inn på nytt.';
    case 'not-active':
      return 'Spillet er ikke aktivt lenger.';
    case 'no-rows':
      return 'Ingenting ble endret. Du har kanskje ikke tilgang, eller noen andre rakk det først.';
    case 'db':
      return GENERIC_DB;
  }
}

/**
 * Samme jobb for wolf- og BBB-valgene (#1832): typet feilkode → norsk setning.
 *
 * Ett oppslag for begge skrivingene fordi de deler halve unionen (`invalid_hole`
 * og hele `ChoiceWriteFailure`), og fordi to nesten like tabeller er nettopp
 * det som driver fra hverandre. Ordlyden er webbens der webben har en
 * (`messages/no.json` → `holes.wolf.errors`); de app-egne kodene er
 * `no_rows` og `db_error`.
 *
 * Skillet mellom «du har ikke lov» og «prøv igjen» er det som betyr noe på
 * banen: det ene er endelig, det andre går over når nettet er tilbake.
 */
export function describeChoiceFailure(
  error:
    | WolfChoiceValidationError
    | BingoBangoBongoValidationError
    | BingoBangoBongoWriteError
    | ChoiceWriteFailure
    | WolfChoiceRefusalReason,
): string {
  switch (error) {
    case 'not_authenticated':
      return 'Du er ikke logget inn lenger. Logg inn på nytt.';
    case 'invalid_hole':
      return 'Ugyldig hullnummer.';
    case 'invalid_choice':
      return 'Ugyldig valg.';
    case 'partner_required':
      return 'Du må velge en partner.';
    case 'partner_must_be_null':
      return 'Lone og Blind Wolf spilles uten partner.';
    case 'partner_cannot_be_wolf':
      return 'Du kan ikke velge deg selv som partner.';
    case 'game_finished':
      return 'Runden er avsluttet. Nå kan ingenting registreres mer.';
    case 'game_not_found':
      return 'Fant ikke spillet. Det kan ha blitt slettet.';
    case 'not_wolf_on_hole':
      return 'Du er ikke Wolf på dette hullet, så du kan ikke velge.';
    case 'game_not_active':
      return 'Du kan bare lagre Wolf-valg mens runden pågår.';
    case 'partner_not_in_game':
      return 'Partneren er ikke med i dette spillet. Velg en annen.';
    case 'hole_taken':
      return 'En annen spiller har alt lagret Wolf-valget på dette hullet.';
    case 'rls_denied':
      return 'Du har ikke lov til å lagre dette valget.';
    case 'no_rows':
      return 'Ingenting ble lagret. Prøv igjen.';
    case 'db_error':
      return 'Fikk ikke lagret valget. Sjekk nettet og prøv igjen.';
  }
}

/**
 * Hvorfor kortet ikke ble levert (#1918; solo og lag siden #2215).
 *
 * Fire av kodene har hver sin setning fordi de krever fire helt ulike ting av
 * spilleren: koble til nett, logge inn på nytt, innse at runden er lukket,
 * eller innse at hen ikke står i den lenger. Resten («ikke deltaker», «fant
 * ikke runden», nettverksfeil, serverfeil) ender i samme «prøv igjen» — de er
 * alle utenfor spillerens kontroll her og nå, og fire varianter av samme råd
 * hjelper ingen. Samme arbeidsdeling som `describeReminderFailure`.
 *
 * Ingen `default`-gren: legger ruta til en kode i `SubmitCardFailure`, faller
 * `tsc` på den manglende returverdien.
 *
 * `cards` is how many cards the button was to deliver.
 */
export function describeSubmitFailure(reason: SubmitCardFailure, cards = 1): string {
  switch (reason) {
    // Den felles nett-linja. «Levering av lagkort krever nett.» ble feil da
    // solo-kortet også gikk hit.
    case 'offline':
      return OFFLINE_NOTE;
    // Delt med lenke-knappene: den samme mangelen i bygget stopper begge, og
    // meldingen skal ikke nevne én av dem.
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    // Samme setning som solo-greina (`describeFailure` → `not-active`): begge
    // havner i det samme feltet på scorekortet, og formatet skal ikke avgjøre
    // om det står «spillet» eller «runden».
    case 'not_active':
      return 'Spillet er ikke aktivt lenger.';
    case 'withdrawn':
      return 'Du er trukket fra dette spillet.';
    // #2580: older builds fall back to «Fikk ikke levert kortet», which is fine.
    case 'tee_shots_short':
      return 'Noen på laget mangler utslag. Se over hullene og prøv igjen.';
    // #2661: webbens `game.submit.errors.marker_required`.
    case 'marker_required':
      return 'Velg en markør før du leverer.';
    case 'network':
    // #2200: appen bygde kroppen (`alsoFor`), så spilleren kan ikke rette noe.
    case 'bad_request':
    case 'forbidden':
    case 'not_found':
    case 'submit_failed':
      return cards > 1 ? 'Fikk ikke levert kortene. Prøv igjen.' : 'Fikk ikke levert kortet. Prøv igjen.';
  }
}
