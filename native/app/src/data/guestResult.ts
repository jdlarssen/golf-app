// native/app/src/data/guestResult.ts
// #3138: «Send resultatet til gjesten» fra appen, på en ferdig runde.
//
// **Hvorfor en rute og ikke en skriving.** Sendingen bytter e-posten på
// gjestens konto i auth og leser gjestens adresse, og begge deler krever
// service-role. Hvem som kan sende (arrangøren, admin, og verten for sine egne
// gjester), avgjør serveren (`lib/games/guestClaimAccess.ts`); appen spør.
// Spillpakken har derfor verken vert eller adresse.
//
// **Wire-kontrakten er frosset** og står i ruta
// (`app/api/games/[id]/guest-result/route.ts`). Denne fila er den andre
// halvdelen; endres den ene, endres den andre i samme PR:
//   GET  /api/games/{id}/guest-result
//     200 { guests: [{ user_id, name, sent_to }] } · 401 unauthorized · 404 not_found
//   POST /api/games/{id}/guest-result { guest_user_id, email }
//     200 { sent_to, mail: 'sent' | 'failed' }
//     400 invalid_body | guest_claim_invalid_email | disposable_email
//     401 unauthorized · 403 forbidden | guest_claim_not_guest | guest_claim_not_maker · 404 not_found
//     409 guest_claim_not_finished | guest_email_taken · 429 rate_limited
//     500 guest_claim_failed
//
// **Adressen sjekkes på telefonen først**, med regelen ruta bruker
// (`normalizeClaimEmail`, `lib/games/guestEmail.ts`). Ingen bruker-tekst her:
// `guestResultCopy.ts` eier setningene.
import { normalizeClaimEmail } from '../../../../lib/games/guestEmail';
import { callWebRoute, type WebApiFailure } from './webApi';

/** En gjest den innloggede kan sende resultatet til. */
export interface GuestResultTarget {
  userId: string;
  name: string | null;
  /** Adressen resultatet gikk til, eller `null` før det er sendt. */
  sentTo: string | null;
}

function readTarget(raw: unknown): GuestResultTarget | null {
  if (raw === null || typeof raw !== 'object') return null;
  const { user_id: userId, name, sent_to: sentTo } = raw as Record<string, unknown>;
  if (typeof userId !== 'string') return null;
  return {
    userId,
    name: typeof name === 'string' ? name : null,
    sentTo: typeof sentTo === 'string' ? sentTo : null,
  };
}

/**
 * Gjestene den innloggede kan sende for. `null` når lesingen feilet: da viser
 * appen ingen seksjon, og sier ingenting. Lista er bare visning; selve
 * sendingen sjekkes på nytt av ruta.
 */
export async function fetchGuestResultTargets(gameId: string): Promise<GuestResultTarget[] | null> {
  const call = await callWebRoute(`/api/games/${encodeURIComponent(gameId)}/guest-result`, 'GET');
  if (!call.ok || call.status !== 200 || !Array.isArray(call.body.guests)) return null;
  return call.body.guests.flatMap((g: unknown) => {
    const target = readTarget(g);
    return target ? [target] : [];
  });
}

export type SendGuestResultFailure =
  | WebApiFailure
  | 'invalid_body'
  | 'guest_claim_invalid_email'
  | 'disposable_email'
  | 'forbidden'
  | 'guest_claim_not_guest'
  | 'guest_claim_not_maker'
  | 'not_found'
  | 'guest_claim_not_finished'
  | 'guest_email_taken'
  | 'rate_limited'
  | 'guest_claim_failed';

export type SendGuestResultOutcome =
  | { ok: true; sentTo: string; mail: 'sent' | 'failed' }
  | { ok: false; reason: SendGuestResultFailure };

/** Kodene ruta kan svare med. `Record<…, true>`: en ny kode uten rad her gir rød tsc. */
const ROUTE_CODES: Record<Exclude<SendGuestResultFailure, WebApiFailure>, true> = {
  invalid_body: true,
  guest_claim_invalid_email: true,
  disposable_email: true,
  forbidden: true,
  guest_claim_not_guest: true,
  guest_claim_not_maker: true,
  not_found: true,
  guest_claim_not_finished: true,
  guest_email_taken: true,
  rate_limited: true,
  guest_claim_failed: true,
};

function readRouteCode(value: unknown): Exclude<SendGuestResultFailure, WebApiFailure> | undefined {
  return typeof value === 'string' && Object.hasOwn(ROUTE_CODES, value)
    ? (value as Exclude<SendGuestResultFailure, WebApiFailure>)
    : undefined;
}

/**
 * Send resultatet til gjestens adresse. Fail-closed: et 200-svar uten en
 * adresse vi kan lese, leses som en feilet sending.
 */
export async function sendGuestResult(
  gameId: string,
  guestUserId: string,
  rawEmail: string,
): Promise<SendGuestResultOutcome> {
  const email = normalizeClaimEmail(rawEmail);
  if (!email) return { ok: false, reason: 'guest_claim_invalid_email' };

  const call = await callWebRoute(`/api/games/${encodeURIComponent(gameId)}/guest-result`, 'POST', {
    guest_user_id: guestUserId,
    email,
  });
  if (!call.ok) return call;
  if (call.status === 200) {
    const { sent_to: sentTo, mail } = call.body;
    if (typeof sentTo !== 'string') return { ok: false, reason: 'guest_claim_failed' };
    return { ok: true, sentTo, mail: mail === 'failed' ? 'failed' : 'sent' };
  }
  if (call.status === 401) return { ok: false, reason: 'unauthorized' };
  return { ok: false, reason: readRouteCode(call.body.error) ?? 'guest_claim_failed' };
}
