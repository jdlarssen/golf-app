// native/app/src/data/webApi.ts
// Native #1891: appens vei til HTTP-rutene på web-deployen — de autentiserte,
// og de som er offentlige på serveren ({@link callPublicWebRoute}).
//
// **Hvorfor rutene finnes.** Alt som krever Node — `notify()`, Resend-mail,
// push, service-role — er utenfor rekkevidde for en telefon. Regelen bor der
// den alltid har bodd, på serveren, og appen spør. #1876 (konto-sletting) satte
// mønsteret; #1889 (purring) er den andre brukeren, og #1917–#1919 arver det.
// Denne fila er grunnen til at det ikke blir en tredje variant.
//
// **Vakt-rekkefølgen ER kontrakten**, ikke en preferanse:
//
// 1. **Nett.** Disse kallene går ALDRI i sync-køen (samme v1-linje som starten
//    og roster-skrivingene), og svaret er heller ikke noe vi kan gjette lokalt.
//    Uten nett stopper vi her, i stedet for i en rå «Network request failed».
// 2. **Adressen.** `EXPO_PUBLIC_WEB_BASE_URL` bakes inn ved bundling. Mangler
//    den, er bygget feil — og da skal appen si det (ærlig-feil-guardrailen fra
//    `supabase.ts`), ikke la knappen gjøre ingenting. Selve lesingen bor i
//    `lib/webLink.ts`, som lenke-knappene deler med oss: én adresse-regel, ett
//    hjem (AGENTS trap 4). Lest her og ikke på modulnivå: et kast ved import
//    ville tatt ned hele appen for en skjerm de fleste aldri åpner.
// 3. **Tokenet.** Uten sesjon finnes det ingenting å autentisere med, og vi
//    sender ikke et kall vi vet blir avvist. Gjelder ikke
//    {@link callPublicWebRoute}: ruta er offentlig på serveren og svaret er ikke
//    personlig, så det sendes ingen token, med eller uten sesjon. De to første
//    vaktene gjelder likt.
//
// **Kroppen bærer verdier, aldri identitet.** #1906 ga profil-lagringen en
// rute, og med den den første kroppen — feltene spilleren skrev inn. Regelen
// under er den samme som da det ikke fantes noen kropp: bruker-id-en kommer
// utelukkende fra tokenet serveren validerer. Sender appen aldri en id, finnes
// det ingen id å forveksle med en annens — og rutene på den andre siden leser
// ingen id fra kroppen, uansett hva som skulle stå der.
// Alt som skal identifisere noe ANNET enn brukeren står i STIEN
// (`/api/games/<id>/remind`), og gates av ruta. Ingen av kallene bruker query.
// Ett unntak (#2200): `submit-team` sender makkernes id-er i `alsoFor`. De er
// et ønske som bare kan snevre inn — serveren spør leveringsregelen selv og
// leverer snittet, så en id utenfor flighten gjør ingenting.
// Samme unntak (#2638): ligastarten (`data/league.ts`) sender medspillerne
// spilleren valgte i `coPlayerIds`. Serveren sjekker hver id mot ligaens
// deltakerliste og avviser hele starten (`not_member`, `co_player_locked`), og
// den som starter kommer fortsatt bare fra tokenet.
// Samme unntak (#3097): gjesteradene (`data/guests.ts`) sender gjestenes id-er.
// Serveren sjekker at hver er en gjest kalleren selv har laget eller brukt, og
// avviser hele kallet ellers (`not_guest`, `foreign_guest`).
//
// Utfallene er TYPEDE koder, aldri bruker-tekst (samme linje som `startGame.ts`
// og `rosterActions.ts`). HTTP-status oversettes én gang, i kaller-modulen, slik
// at skjermen aldri leser et statusnummer.
import { appVersionHeaders } from '../lib/appBuild';
import { webUrl } from '../lib/webLink';
import { supabase } from '../supabase';
import { isDeviceOnline } from './syncTriggers';
import { timedFetch } from './timedFetch';

/**
 * Det som kan stoppe et kall FØR ruta har sagt noe.
 *
 * Bevisst uten wire-koder: alt her er appens egen tilstand. Hva ruta svarte
 * oversetter hver kaller selv, med sitt eget vokabular (`AccountDeleteFailure`,
 * `ReminderFailure`) — statusnumrene betyr ikke det samme for to ulike ruter.
 */
export type WebApiFailure = 'offline' | 'no-web-base-url' | 'unauthorized' | 'network';

/** Det ruta kan svare med, etter at JSON-en er lest trygt. */
export type WebApiCall =
  | { ok: true; status: number; body: Record<string, unknown> }
  | { ok: false; reason: WebApiFailure };

/**
 * Bearer-tokenet for denne enheten, eller hvorfor vi ikke har det.
 *
 * Samme form som `currentDeviceUserId` i `supabase.ts`: `getSession` leser
 * lokalt lager og svarer også uten nett, og et kast skal aldri velte flyten —
 * det leses som «ingen sesjon», og kalleren stopper med `unauthorized` i stedet
 * for å sende et kall uten token.
 *
 * Er tokenet utløpt, fornyer `getSession` det på nettet. Når ikke fornyelsen
 * fram, er spilleren fortsatt innlogget (#3044): da er svaret `network`.
 */
async function accessToken(): Promise<{ token: string } | { reason: 'unauthorized' | 'network' }> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (data.session) return { token: data.session.access_token };
    return { reason: error?.name === 'AuthRetryableFetchError' ? 'network' : 'unauthorized' };
  } catch {
    return { reason: 'unauthorized' };
  }
}

/**
 * Kroppen som et objekt, uansett hva som kom.
 *
 * En 500 kan komme fra et lag foran appen vår og være HTML, og en 401 kan være
 * tom. `response.json()` kaster på begge. Statusen har vi allerede lest, så et
 * uleselig svar skal ikke bli en annen feil enn den statusen sier.
 */
async function readBody(response: Response): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = await response.json();
    return parsed !== null && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

/**
 * Ett kall mot en app→server-rute, med alle guardene foran i fast rekkefølge.
 *
 * @param path stien på web-deployen, f.eks. `/api/account/delete`.
 * @param method verbet ruta forventer. `DELETE` kom med #1917, der angre-trekk
 *   er den motsatte handlingen på samme sti — verbet bærer handlingen, så
 *   kroppen slipper å gjøre det.
 * @param body feltverdiene ruta skal lagre, eller `undefined` for de kallene
 *   som ikke har noe å sende. Tillegget er additivt med vilje: uten `body`
 *   sendes hverken `Content-Type` eller kropp, så slettingen (#1876) og
 *   purringen (#1889) går på nettet nøyaktig som før. Aldri en id her — se
 *   fil-kommentaren.
 * @param options.timeoutMs et eget tidstak for dette kallet, når svaret kan
 *   være stort (#2332: hele dataeksporten). Utelatt gir `timedFetch` sitt tak.
 */
export async function callWebRoute(
  path: string,
  method: Method,
  body?: Record<string, unknown>,
  options?: { timeoutMs?: number },
): Promise<WebApiCall> {
  if (!isDeviceOnline()) return { ok: false, reason: 'offline' };

  const target = webUrl(path);
  if (!target.ok) return { ok: false, reason: target.reason };

  const access = await accessToken();
  if ('reason' in access) return { ok: false, reason: access.reason };

  return send(target.url, path, method, { Authorization: `Bearer ${access.token}` }, body, options?.timeoutMs);
}

/**
 * Ett kall mot en rute som er offentlig på serveren (#2216, #2619). Svaret er
 * ikke personlig, så det sendes ingen token, også når appen har en sesjon. En
 * rute som trenger tokenet, hører til i {@link callWebRoute}.
 *
 * Samme vakter for nett og adresse som {@link callWebRoute}, men ruta sjekker
 * ingen token. Svaret leses likt. Vernet mot misbruk er serverens fartsgrenser,
 * ikke noe appen sender.
 */
export async function callPublicWebRoute(
  path: string,
  method: Method,
  body?: Record<string, unknown>,
): Promise<WebApiCall> {
  if (!isDeviceOnline()) return { ok: false, reason: 'offline' };

  const target = webUrl(path);
  if (!target.ok) return { ok: false, reason: target.reason };

  return send(target.url, path, method, {}, body);
}

/** Selve kallet og lesingen av svaret, delt av de to inngangene over. */
async function send(
  url: string,
  path: string,
  method: Method,
  auth: Record<string, string>,
  body: Record<string, unknown> | undefined,
  timeoutMs?: number,
): Promise<WebApiCall> {
  try {
    // #1954 D2: tidstaket. Et kall som når det, havner i catch-en under som
    // 'network', slik at knappen sier «sjekk nettet» i stedet for å stå og vente.
    const response = await timedFetch(url, {
      method,
      headers: {
        ...auth,
        ...appVersionHeaders(),
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }, timeoutMs);
    return { ok: true, status: response.status, body: await readBody(response) };
  } catch (err) {
    console.error(`[webApi] ${method} ${path} feilet`, err);
    return { ok: false, reason: 'network' };
  }
}

/**
 * Koden i et avslag. `reason` er en grunn eldre apper ikke kjenner; de leser
 * `error`, som alltid er en kode de har (`lib/api/refusalBody.ts`, #3174).
 */
export function refusalCode(body: Record<string, unknown>): unknown {
  return body.reason ?? body.error;
}
