// native/app/src/data/guests.ts
// #3097: gjester fra appen — «+ Gjest» i «Nytt spill» og under «Styr spillere».
//
// **Hvorfor ruter og ikke en skriving.** En gjest er en skygge-bruker i auth
// (`createGuestUser`), og gjesteraden i `game_players` stoppes av vakta (0115,
// `is_invite_eligible` i 0259) for en innlogget klient: gjesten er verken venn,
// medspiller eller klubbmedlem. Begge deler krever service-role, så regelen bor
// på serveren og appen spør. Nettets veiviser gjør det i de samme to trinnene:
// gjesten lages når arrangøren legger den til, raden skrives ved publisering.
//
// **Wire-kontraktene er frosset** og står i rutene. Denne fila er den andre
// halvdelen; endres den ene, endres den andre i samme PR:
//   POST /api/games/guests { name, hcp, tee }
//     200 { id, name, hcp_index, tee, gender, level }
//     400 guest_invalid_name | guest_invalid_hcp | guest_invalid_tee | blocked_word
//     401 unauthorized · 429 rate_limited · 500 guest_auth_create_failed
//   GET /api/games/guests (#3174)
//     200 { guests: [{ id, name, hcp_index, tee }] } · 401 unauthorized · 500 guests_read_failed
//   POST /api/games/{id}/guest-players { players: [{ user_id, team_number, flight_number, tee }] }
//     200 { added } · 400 invalid_body · 401 unauthorized
//     403 forbidden | not_guest | foreign_guest · 404 not_found
//     409 game_locked | game_full · 500 db_players
//
// **Navn og handicap sjekkes på telefonen først**, med den samme regelen ruta
// bruker (`parseGuestProfile`, `lib/games/guestProfile.ts`). Et ugyldig felt gir
// nettets feiltekst uten at et kall går ut.
//
// Vakt-rekkefølgen (nett → adresse → token → kall) er `webApi.ts` sin. Ingen
// bruker-tekst her: `guestCopy.ts` eier setningene.
import type { EarlierGuest } from '../../../../lib/games/earlierGuests';
import { parseGuestProfile, type GuestTee } from '../../../../lib/games/guestProfile';
import { callWebRoute, refusalCode, type WebApiFailure } from './webApi';

/** En gjest arrangøren nettopp har laget. Feltene er `RosterCandidate` sine. */
export interface CreatedGuest {
  id: string;
  name: string;
  hcpIndex: number;
  tee: GuestTee;
  /** Rå `users.gender`: `'mens' | 'ladies'`, eller null for en junior. */
  gender: string | null;
  level: string | null;
}

/**
 * Hvorfor gjesten ikke ble laget. De fire første er appens egen tilstand
 * ({@link WebApiFailure}); resten er rutas `error`, med wire-stavemåten.
 * `guest_auth_create_failed` er også fallbacken for et svar vi ikke kjenner.
 */
export type CreateGuestFailure =
  | WebApiFailure
  | 'guest_invalid_name'
  | 'guest_invalid_hcp'
  | 'guest_invalid_tee'
  | 'blocked_word'
  | 'rate_limited'
  | 'guest_auth_create_failed';

export type CreateGuestResult =
  | { ok: true; guest: CreatedGuest }
  | { ok: false; reason: CreateGuestFailure };

const VALIDATION_CODES = ['guest_invalid_name', 'guest_invalid_hcp', 'guest_invalid_tee', 'blocked_word'] as const;

function isValidationCode(value: unknown): value is (typeof VALIDATION_CODES)[number] {
  return typeof value === 'string' && (VALIDATION_CODES as readonly string[]).includes(value);
}

function readGuest(body: Record<string, unknown>): CreatedGuest | null {
  const { id, name, hcp_index: hcp, tee, gender, level } = body;
  if (typeof id !== 'string' || typeof name !== 'string' || typeof hcp !== 'number') return null;
  if (tee !== 'M' && tee !== 'D' && tee !== 'J') return null;
  return {
    id,
    name,
    hcpIndex: hcp,
    tee,
    gender: typeof gender === 'string' ? gender : null,
    level: typeof level === 'string' ? level : null,
  };
}

function readEarlierGuest(raw: unknown): EarlierGuest | null {
  if (raw === null || typeof raw !== 'object') return null;
  const { id, name, hcp_index: hcpIndex, tee } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || typeof name !== 'string' || typeof hcpIndex !== 'number') return null;
  if (tee !== 'M' && tee !== 'D' && tee !== 'J') return null;
  return { id, name, hcpIndex, tee };
}

/**
 * Gjestene den innloggede har hatt med før (#3174). Lista er en snarvei over
 * skjemaet, så alt annet enn et godt svar gir en tom liste: uten nett, med en
 * eldre server og ved en feil er skjemaet som uten lista.
 */
export async function fetchEarlierGuests(): Promise<EarlierGuest[]> {
  try {
    const call = await callWebRoute('/api/games/guests', 'GET');
    if (!call.ok || call.status !== 200 || !Array.isArray(call.body.guests)) return [];
    return call.body.guests.flatMap((raw: unknown) => readEarlierGuest(raw) ?? []);
  } catch {
    return [];
  }
}

/**
 * Lag gjesten. Raden i runden skrives først ved publisering
 * ({@link addGuestRows}).
 *
 * Fail-closed: kommer 200 uten en gjest vi kan lese, har wiren driftet, og en
 * gjest uten id kan ikke legges i runden.
 */
export async function createGuest(raw: {
  name: string;
  hcp: string;
  tee: GuestTee;
}): Promise<CreateGuestResult> {
  const parsed = parseGuestProfile(raw);
  if (!parsed.ok) return { ok: false, reason: parsed.error };

  const call = await callWebRoute('/api/games/guests', 'POST', {
    name: raw.name,
    hcp: raw.hcp,
    tee: raw.tee,
  });
  if (!call.ok) return call;

  if (call.status === 200) {
    const guest = readGuest(call.body);
    return guest ? { ok: true, guest } : { ok: false, reason: 'guest_auth_create_failed' };
  }
  if (call.status === 401) return { ok: false, reason: 'unauthorized' };
  if (call.status === 429) return { ok: false, reason: 'rate_limited' };
  if (call.status === 400 && isValidationCode(call.body.error)) {
    return { ok: false, reason: call.body.error };
  }
  return { ok: false, reason: 'guest_auth_create_failed' };
}

/** Én gjesterad slik ruta tar den. */
export interface GuestRow {
  userId: string;
  teamNumber: number | null;
  flightNumber: number | null;
  tee: GuestTee;
}

export type AddGuestRowsFailure =
  | WebApiFailure
  | 'invalid_body'
  | 'forbidden'
  | 'not_guest'
  | 'foreign_guest'
  | 'not_found'
  | 'game_locked'
  | 'cup_roster_locked'
  | 'game_full'
  | 'db_players';

export type AddGuestRowsResult = { ok: true } | { ok: false; reason: AddGuestRowsFailure };

/** Kodene ruta kan svare med. `Record<…, true>`: en ny kode uten rad her gir rød tsc. */
const ROUTE_CODES: Record<Exclude<AddGuestRowsFailure, WebApiFailure>, true> = {
  invalid_body: true,
  forbidden: true,
  not_guest: true,
  foreign_guest: true,
  not_found: true,
  game_locked: true,
  cup_roster_locked: true,
  game_full: true,
  db_players: true,
};

function readRouteCode(value: unknown): Exclude<AddGuestRowsFailure, WebApiFailure> | undefined {
  return typeof value === 'string' && Object.hasOwn(ROUTE_CODES, value)
    ? (value as Exclude<AddGuestRowsFailure, WebApiFailure>)
    : undefined;
}

/**
 * Skriv gjesteradene i en planlagt runde.
 *
 * Kroppen bærer gjestenes id-er, som `submit-team` bærer makkernes
 * (`webApi.ts`): et ønske ruta sjekker id for id. Ruta skriver med upsert, så
 * et nytt forsøk etter et tidsavbrudd gir ingen dobbel rad.
 */
export async function addGuestRows(
  gameId: string,
  rows: readonly GuestRow[],
): Promise<AddGuestRowsResult> {
  const call = await callWebRoute(`/api/games/${encodeURIComponent(gameId)}/guest-players`, 'POST', {
    players: rows.map((row) => ({
      user_id: row.userId,
      team_number: row.teamNumber,
      flight_number: row.flightNumber,
      tee: row.tee,
    })),
  });
  if (!call.ok) return call;
  if (call.status === 200) return { ok: true };
  if (call.status === 401) return { ok: false, reason: 'unauthorized' };
  return { ok: false, reason: readRouteCode(refusalCode(call.body)) ?? 'db_players' };
}
