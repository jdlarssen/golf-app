// native/app/src/data/guestResult.test.ts
// #3138: «Send resultatet til gjesten» sett fra appen. Fila kjenner bare koder
// og kropper: setningene er `guestResultCopy.test.ts` sine, og reglene er
// rutas (`app/api/games/[id]/guest-result/route.test.ts`).
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import {
  BASE_URL,
  GAME_ID,
  mockFetch,
  mockNetwork,
  requestInit,
  respondWith,
  useWebRoute,
} from '../test/webRouteHarness';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('./syncTriggers', () => ({
  isDeviceOnline: () => mockNetwork.online,
}));

type GuestResult = typeof import('./guestResult');

function api(): GuestResult {
  return require('./guestResult') as GuestResult;
}

const GUEST_ID = '44444444-4444-4444-4444-444444444444';
const URL = `${BASE_URL}/api/games/${GAME_ID}/guest-result`;

describe('fetchGuestResultTargets', () => {
  useWebRoute();

  it('leser gjestene fra ruta', async () => {
    respondWith(200, {
      guests: [
        { user_id: GUEST_ID, name: 'Gina Gjest', sent_to: null },
        { user_id: 'g2', name: null, sent_to: 'tor@example.com' },
        { name: 'uten id' },
      ],
    });
    expect(await api().fetchGuestResultTargets(GAME_ID)).toEqual([
      { userId: GUEST_ID, name: 'Gina Gjest', sentTo: null },
      { userId: 'g2', name: null, sentTo: 'tor@example.com' },
    ]);
    expect(mockFetch.mock.calls[0][0]).toBe(URL);
    expect(requestInit().method).toBe('GET');
  });

  it.each([
    [404, { error: 'not_found' }],
    [500, {}],
    [200, { guests: 'ikke en liste' }],
  ])('%s %j gir null', async (status, body) => {
    respondWith(status, body);
    expect(await api().fetchGuestResultTargets(GAME_ID)).toBeNull();
  });

  it('uten nett går ingen kall ut', async () => {
    mockNetwork.online = false;
    expect(await api().fetchGuestResultTargets(GAME_ID)).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('sendGuestResult', () => {
  useWebRoute();

  it('sender gjesten og adressen, normalisert, på wire-formen', async () => {
    respondWith(200, { sent_to: 'gina@example.com', mail: 'sent' });
    expect(await api().sendGuestResult(GAME_ID, GUEST_ID, '  Gina@Example.com ')).toEqual({
      ok: true,
      sentTo: 'gina@example.com',
      mail: 'sent',
    });
    expect(mockFetch.mock.calls[0][0]).toBe(URL);
    expect(requestInit().method).toBe('POST');
    expect(JSON.parse(String(requestInit().body))).toEqual({
      guest_user_id: GUEST_ID,
      email: 'gina@example.com',
    });
  });

  it('en feilet e-post sier mail: failed', async () => {
    respondWith(200, { sent_to: 'gina@example.com', mail: 'failed' });
    expect(await api().sendGuestResult(GAME_ID, GUEST_ID, 'gina@example.com')).toEqual({
      ok: true,
      sentTo: 'gina@example.com',
      mail: 'failed',
    });
  });

  it.each(['', 'gina.example.com', 'gjest+1@guest.tornygolf.no'])(
    'en ugyldig adresse (%j) stoppes på telefonen, uten kall',
    async (email) => {
      expect(await api().sendGuestResult(GAME_ID, GUEST_ID, email)).toEqual({
        ok: false,
        reason: 'guest_claim_invalid_email',
      });
      expect(mockFetch).not.toHaveBeenCalled();
    },
  );

  it.each([
    [409, 'guest_email_taken'],
    [403, 'guest_claim_not_maker'],
    [409, 'guest_claim_not_finished'],
    [403, 'forbidden'],
    [400, 'disposable_email'],
    [429, 'rate_limited'],
    [404, 'not_found'],
  ])('%s %s gir koden videre', async (status, code) => {
    respondWith(status, { error: code });
    expect(await api().sendGuestResult(GAME_ID, GUEST_ID, 'gina@example.com')).toEqual({
      ok: false,
      reason: code,
    });
  });

  it('401 er unauthorized, og en kode vi ikke kjenner blir guest_claim_failed', async () => {
    respondWith(401, {});
    expect(await api().sendGuestResult(GAME_ID, GUEST_ID, 'gina@example.com')).toEqual({
      ok: false,
      reason: 'unauthorized',
    });
    respondWith(502, {});
    expect(await api().sendGuestResult(GAME_ID, GUEST_ID, 'gina@example.com')).toEqual({
      ok: false,
      reason: 'guest_claim_failed',
    });
  });

  it('200 uten adresse er fail-closed', async () => {
    respondWith(200, { mail: 'sent' });
    expect(await api().sendGuestResult(GAME_ID, GUEST_ID, 'gina@example.com')).toEqual({
      ok: false,
      reason: 'guest_claim_failed',
    });
  });

  it('uten nett går ingen kall ut', async () => {
    mockNetwork.online = false;
    expect(await api().sendGuestResult(GAME_ID, GUEST_ID, 'gina@example.com')).toEqual({
      ok: false,
      reason: 'offline',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
