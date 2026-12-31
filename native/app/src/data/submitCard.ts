// native/app/src/data/submitCard.ts
// Native #1918, #2215, #2200: «Lever» fra scorekortet — solo, lag og flighten.
//
// **Hvorfor en rute og ikke en skriving.** I formatene som kollapser til ett
// lagkort markerer leveringen HELE lagets aktive, uleverte rader, og det krever
// service-role: RLS lar appen bare skrive sin egen `game_players`-rad. Varslene
// som følger med (`peer_approval_request` til attestantene, `scorecard_submitted`
// til arrangøren, «Alle har levert» når siste kort er inne, #2203) er
// `server-only` (`notify()` + Resend) i begge formene. Fram til #2215 skrev
// solo-greina rett i basen og hoppet dermed over varslene. Nå går begge hit.
// Regelen om hva en levering ER (WD-porten, idempotensen, lag-deteksjonen,
// søsken-kaskaden) bor i `lib/games/submitScorecardCore.ts` og speiles ALDRI her
// (AGENTS trap 4). Appen spør ruta og viser svaret.
//
// **Wire-kontrakten er frosset** og står i ruta
// (`app/api/games/[id]/submit-team/route.ts`). Stien heter fortsatt
// `submit-team`, fordi installerte bygg kaller den. Kjernen avgjør selv om
// kortet er et lagkort eller et solo-kort. Denne fila er den andre halvdelen av
// kontrakten; endres den ene, endres den andre i samme PR:
//   POST /api/games/{id}/submit-team
//     [{ alsoFor: string[], markerUserId?: string, emptyHolesOk?: string[] }]
//     200 { submitted: number, alreadySubmitted: boolean, alsoDelivered: number }
//     400 bad_request · 401 unauthorized · 403 forbidden · 404 not_found
//     409 not_active · 412 tee_shots_short · 422 withdrawn · 500 submit_failed
//     428 marker_required (#2661: en simulatorliga trenger en markør fra ligaen;
//         ruta skiller mellom manglende, seg selv og utenfor ligaen i kroppen,
//         appen viser én melding)
//
// **Makkerne i samme kall (#2200).** Den som fører for flighten, leverer
// makkernes kort med det samme trykket: id-ene står i `alsoFor`. Lista er et
// ønske som bare kan snevre inn. Serveren spør leveringsregelen selv
// (`lib/games/flightDelivery.ts`) og leverer snittet. Uten makkere sendes ingen
// kropp, slik installerte bygg alltid har gjort.
//
// Vakt-rekkefølgen (nett → adresse → token → kall) og den trygge kropp-lesingen
// er `webApi.ts` sin; her ligger bare oversettelsen fra status til kode og
// avlesningen av det ene feltet skjermen trenger. Ingen bruker-tekst —
// `lib/actionFeedback.ts` eier setningene, slik `endGameCopy.ts` eier dem for
// `endGame.ts`.
import { callWebRoute, type WebApiFailure } from './webApi';

/**
 * Hvorfor kortet ikke ble levert.
 *
 * De fire første er appens egen tilstand ({@link WebApiFailure}); resten er
 * `error`-verdiene ruta svarer med, og beholder derfor wire-stavemåten med
 * understrek. Samme blanding som `ReminderFailure`, og med vilje: en kode som
 * kom fra nettverket skal se ut som det den kom som.
 *
 * `withdrawn` og `not_active` er to koder og ikke to grener av én 409, fordi de
 * betyr helt ulike ting for spilleren — den ene er endelig for hen, den andre
 * for runden. Appen leser KUN statusen, så skillet må stå i wiren.
 */
export type SubmitCardFailure =
  | WebApiFailure
  | 'bad_request'
  | 'forbidden'
  | 'not_found'
  | 'not_active'
  | 'withdrawn'
  // #2580: «Hvem sitt utslag» is on and someone on the team is short.
  | 'tee_shots_short'
  // #2661: a simulator league needs a marker from the league.
  | 'marker_required'
  | 'submit_failed';

/**
 * Utfallet av ett trykk.
 *
 * `alreadySubmitted` er sant når kortet alt sto som levert — UPDATE-en traff 0
 * rader, og det ER det lovlige utfallet av et dobbelttrykk, eller av at
 * makkeren rakk det først. Feltet styrer ordlyd, ikke suksess: kortet er levert
 * uansett hvilken vei det gikk. `alsoDelivered` er hvor mange av makkerkortene
 * i `alsoFor` som faktisk ble levert (#2200); mangler feltet, er det 0.
 */
export type SubmitCardResult =
  | { ok: true; alreadySubmitted: boolean; alsoDelivered: number }
  | { ok: false; reason: SubmitCardFailure };

/**
 * Stien for ett spill. `encodeURIComponent` selv om id-en er en uuid fra vår
 * egen bundle: en sti bygget av data skal kodes der den bygges, ikke der noen
 * senere antar at den var trygg.
 */
function submitCardPath(gameId: string): string {
  return `/api/games/${encodeURIComponent(gameId)}/submit-team`;
}

/**
 * Status → kode, oversatt ÉN gang. Alt over 200 ender her, slik at skjermen
 * aldri leser et statusnummer.
 *
 * Kroppens `error`-felt leses bevisst ikke: ruta sender de samme kodene som
 * statusene betyr, og å stole på begge ville gitt to sannheter om samme svar.
 */
function failureForStatus(status: number): SubmitCardFailure {
  if (status === 400) return 'bad_request';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'not_active';
  if (status === 412) return 'tee_shots_short';
  if (status === 422) return 'withdrawn';
  if (status === 428) return 'marker_required';
  return 'submit_failed';
}

/**
 * Lever kortet: spillerens eget, eller hele lagets i et lagformat — og kortene
 * til makkerne i `alsoFor`, dem spilleren har ført for (#2200).
 *
 * **200 ER kvitteringen.** Varslene på serversiden er best-effort
 * (`Promise.allSettled`), så ruta svarer 200 selv om en mail ikke gikk — og
 * appen skal si det samme. `alreadySubmitted` er informasjon om HVILKEN vei det
 * gikk: mangler feltet, faller det til `false` og svaret er fortsatt suksess.
 * Samme resonnement som `reminded` i purringen — å kalle en fullført handling
 * mislykket fordi et informasjonsfelt manglet, forteller spilleren det motsatte
 * av det som skjedde.
 *
 * Et lagkort låses for alle på laget, ikke bare for den som trykket. Advarselen
 * om det bor på skjermen, foran trykket; her er det for sent å spørre.
 */
export async function submitCard(
  gameId: string,
  alsoFor: readonly string[] = [],
  /** #2661: the marker picked in a simulator league; omitted elsewhere. */
  markerUserId?: string,
  /** #3174: dem i `alsoFor` spilleren har svart ja til å levere med tomme hull. */
  emptyHolesOk: readonly string[] = [],
): Promise<SubmitCardResult> {
  const body = {
    ...(alsoFor.length > 0 ? { alsoFor: [...alsoFor] } : {}),
    ...(markerUserId ? { markerUserId } : {}),
    ...(emptyHolesOk.length > 0 ? { emptyHolesOk: [...emptyHolesOk] } : {}),
  };
  const call = await callWebRoute(
    submitCardPath(gameId),
    'POST',
    Object.keys(body).length > 0 ? body : undefined,
  );
  if (!call.ok) return call;

  if (call.status === 200) {
    // #2200: hvor mange makkerkort serveren faktisk leverte. Den snevrer inn
    // med sin egen regel, så skjermen sammenligner med hvor mange den ba om.
    const alsoDelivered = call.body.alsoDelivered;
    return {
      ok: true,
      alreadySubmitted: call.body.alreadySubmitted === true,
      alsoDelivered: typeof alsoDelivered === 'number' ? alsoDelivered : 0,
    };
  }

  return { ok: false, reason: failureForStatus(call.status) };
}
