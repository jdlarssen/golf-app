// native/app/src/data/guests.test.ts
// #3097: gjestene sett fra appen. Fila kjenner bare koder og kropper:
// setningene er `guestCopy.test.ts` sine, og reglene er rutenes
// (`app/api/games/guests/route.test.ts`, `…/guest-players/route.test.ts`).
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

type Guests = typeof import('./guests');

function api(): Guests {
  return require('./guests') as Guests;
}

const GUEST_ID = '44444444-4444-4444-4444-444444444444';

describe('fetchEarlierGuests', () => {
  useWebRoute();
  const anna = { id: GUEST_ID, name: 'Anna', hcp_index: 24.6, tee: 'D' };

  it('gir gjestene fra før, og hopper over en den ikke kan lese', async () => {
    respondWith(200, { guests: [anna, { ...anna, tee: 'X' }, null] });
    expect(await api().fetchEarlierGuests()).toEqual([{ id: GUEST_ID, name: 'Anna', hcpIndex: 24.6, tee: 'D' }]);
    expect(mockFetch.mock.calls[0][0]).toBe(`${BASE_URL}/api/games/guests`);
    expect(requestInit().method).toBe('GET');
  });

  // En eldre server har bare POST, og svarer 405.
  it.each([
    [405, {}],
    [401, { error: 'unauthorized' }],
    [500, { error: 'guests_read_failed' }],
    [200, { noe: 'annet' }],
  ])('svaret %i %j er en tom liste', async (status, body) => {
    respondWith(status, body);
    expect(await api().fetchEarlierGuests()).toEqual([]);
  });

  it('uten nett er lista tom, og ingen kall går ut', async () => {
    mockNetwork.online = false;
    expect(await api().fetchEarlierGuests()).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('createGuest', () => {
  useWebRoute();

  it('et ugyldig handicap stoppes på telefonen, uten kall', async () => {
    expect(await api().createGuest({ name: 'Ola', hcp: '60', tee: 'M' })).toEqual({
      ok: false,
      reason: 'guest_invalid_hcp',
    });
    expect(await api().createGuest({ name: ' ', hcp: '12', tee: 'M' })).toEqual({
      ok: false,
      reason: 'guest_invalid_name',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('sender navn, handicap og tee, og ingen id', async () => {
    respondWith(200, {
      id: GUEST_ID,
      name: 'Ola',
      hcp_index: -2,
      tee: 'M',
      gender: 'mens',
      level: 'normal',
    });

    expect(await api().createGuest({ name: 'Ola', hcp: '+2', tee: 'M' })).toEqual({
      ok: true,
      guest: { id: GUEST_ID, name: 'Ola', hcpIndex: -2, tee: 'M', gender: 'mens', level: 'normal' },
    });
    expect(mockFetch.mock.calls[0][0]).toBe(`${BASE_URL}/api/games/guests`);
    expect(JSON.parse(String(requestInit().body))).toEqual({ name: 'Ola', hcp: '+2', tee: 'M' });
  });

  it('200 uten en gjest vi kan lese, er fail-closed', async () => {
    respondWith(200, { name: 'Ola' });
    expect(await api().createGuest({ name: 'Ola', hcp: '12', tee: 'M' })).toEqual({
      ok: false,
      reason: 'guest_auth_create_failed',
    });
  });

  it.each([
    [429, { error: 'rate_limited' }, 'rate_limited'],
    [401, { error: 'unauthorized' }, 'unauthorized'],
    [400, { error: 'guest_invalid_tee' }, 'guest_invalid_tee'],
    [400, { error: 'blocked_word' }, 'blocked_word'],
    [400, { error: 'noe annet' }, 'guest_auth_create_failed'],
    [500, { error: 'guest_auth_create_failed' }, 'guest_auth_create_failed'],
  ])('%s %j → %s', async (status, body, reason) => {
    respondWith(status, body);
    expect(await api().createGuest({ name: 'Ola', hcp: '12', tee: 'M' })).toEqual({
      ok: false,
      reason,
    });
  });

  it('uten nett går ingen kall ut', async () => {
    mockNetwork.online = false;
    expect(await api().createGuest({ name: 'Ola', hcp: '12', tee: 'M' })).toEqual({
      ok: false,
      reason: 'offline',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('addGuestRows', () => {
  useWebRoute();

  const ROW = { userId: GUEST_ID, teamNumber: 2, flightNumber: 1, tee: 'D' as const };

  it('sender radene på wire-formen, med runden i stien', async () => {
    respondWith(200, { added: 1 });

    expect(await api().addGuestRows(GAME_ID, [ROW])).toEqual({ ok: true });
    expect(mockFetch.mock.calls[0][0]).toBe(`${BASE_URL}/api/games/${GAME_ID}/guest-players`);
    expect(JSON.parse(String(requestInit().body))).toEqual({
      players: [{ user_id: GUEST_ID, team_number: 2, flight_number: 1, tee: 'D' }],
    });
  });

  it.each([
    [403, 'foreign_guest'],
    [403, 'not_guest'],
    [409, 'game_full'],
    [409, 'game_locked'],
    [404, 'not_found'],
  ])('%s %s gir koden videre', async (status, code) => {
    respondWith(status, { error: code });
    expect(await api().addGuestRows(GAME_ID, [ROW])).toEqual({ ok: false, reason: code });
  });

  it('cupen er i gang: ruta sender den nye koden i reason (#3174)', async () => {
    respondWith(409, { error: 'game_locked', reason: 'cup_roster_locked' });
    expect(await api().addGuestRows(GAME_ID, [ROW])).toEqual({ ok: false, reason: 'cup_roster_locked' });
  });

  it('en kode vi ikke kjenner, blir db_players', async () => {
    respondWith(502, {});
    expect(await api().addGuestRows(GAME_ID, [ROW])).toEqual({ ok: false, reason: 'db_players' });
  });
});
