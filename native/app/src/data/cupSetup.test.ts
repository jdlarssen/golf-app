// #2752: klienten for oppsettet og cup-lenka. Reglene er på serveren; her låses stiene,
// kroppene, og at en status blir en kode.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter nettet er satt */
import { BASE_URL, mockFetch, mockNetwork, respondWith, useWebRoute } from '../test/webRouteHarness';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('./syncTriggers', () => ({
  isDeviceOnline: () => mockNetwork.online,
}));

const api = () => require('./cupSetup') as typeof import('./cupSetup');
const sent = () => {
  const [url, init] = mockFetch.mock.calls[0];
  return { url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined };
};

const DETAILS = { name: 'Cup', team1Name: 'Nord', team2Name: 'Sør', winPoints: '', tiePoints: '' };
const PLAN = {
  courseId: 'bane',
  teeBoxId: 'tee',
  teeOffAt: null,
  presetId: 'singler',
  customSessions: null,
  strategy: 'random' as const,
  bestBallAllowancePct: null,
};

describe('data/cupSetup', () => {
  describe('deleteCup', () => {
    it('sender DELETE til ruta, og 200 er slettet', async () => {
      respondWith(200, { ok: true, name: 'Cup' });
      expect(await api().deleteCup('c')).toEqual({ ok: true });
      expect(sent()).toMatchObject({ url: `${BASE_URL}/api/cup/c/delete`, method: 'DELETE' });
    });

    it('«borte» må komme fra ruta selv: en 404 uten kropp er ikke en slettet cup', async () => {
      respondWith(404, { error: 'not_found' });
      expect(await api().deleteCup('c')).toEqual({ ok: false, reason: 'not_found' });
      mockFetch.mockClear();
      respondWith(404, null);
      expect(await api().deleteCup('c')).toEqual({ ok: false, reason: 'delete_failed' });
    });

    it('et nei beholder koden sin', async () => {
      respondWith(409, { error: 'not_draft' });
      expect(await api().deleteCup('c')).toEqual({ ok: false, reason: 'not_draft' });
    });
  });

  useWebRoute();

  it('en gjest som sto på lista alt, kommer med plassen; en eldre server sier den ikke', async () => {
    const guest = { name: 'Bo', hcp: '18', tee: 'M' as const, teamNumber: 2 as const, groupNumber: 1, guestId: 'bo' };
    const seat = { teamNumber: 1, groupNumber: 2 };
    respondWith(200, { ok: true, userId: 'bo', seat });
    expect(await api().addCupGuest('c', guest)).toEqual({ ok: true, seat });
    respondWith(200, { ok: true, userId: 'bo' });
    expect(await api().addCupGuest('c', guest)).toEqual({ ok: true });
    respondWith(409, { error: 'group_full' });
    expect(await api().addCupGuest('c', guest)).toEqual({ ok: false, reason: 'group_full' });
  });

  it('en ny cup gir id-en, og en 200 uten id er en feil', async () => {
    respondWith(200, { id: 'ny' });
    await expect(api().createCup(DETAILS)).resolves.toEqual({ ok: true, id: 'ny' });
    expect(sent()).toEqual({ url: `${BASE_URL}/api/cup`, method: 'POST', body: DETAILS });

    respondWith(200, {});
    await expect(api().createCup(DETAILS)).resolves.toEqual({ ok: false, reason: 'cup_insert_failed' });
  });

  it('en regel som sier nei: koden fra ruta', async () => {
    respondWith(409, { error: 'cup_team_dup' });
    await expect(api().createCup(DETAILS)).resolves.toEqual({ ok: false, reason: 'cup_team_dup' });
  });

  // #3019: ordfilteret i 0259 sa nei til cupnavnet eller et lagnavn.
  it('ordfilteret: koden fra ruta', async () => {
    respondWith(409, { error: 'blocked_word' });
    await expect(api().createCup(DETAILS)).resolves.toEqual({ ok: false, reason: 'blocked_word' });
  });

  it('planen og sidepoengene går til hver sin rute', async () => {
    respondWith(200, { ok: true });
    await expect(api().saveCupPlan('c', PLAN)).resolves.toEqual({ ok: true });
    expect(sent()).toEqual({ url: `${BASE_URL}/api/cup/c/plan`, method: 'PUT', body: PLAN });

    mockFetch.mockClear();
    respondWith(200, { ok: true });
    const awards = [{ kind: 'ctp' as const, holeNumber: 7, points: 1, winnerCount: 1 }];
    await api().saveCupSideAwards('c', awards);
    expect(sent()).toEqual({ url: `${BASE_URL}/api/cup/c/side-awards`, method: 'PUT', body: { awards } });
  });

  it('spillerlista: legg til og fjern', async () => {
    respondWith(200, { ok: true });
    await api().addCupParticipant('c', 'u');
    expect(sent()).toEqual({ url: `${BASE_URL}/api/cup/c/participants`, method: 'POST', body: { userId: 'u' } });

    mockFetch.mockClear();
    respondWith(200, { ok: true });
    await api().removeCupParticipant('c', 'u');
    expect(sent()).toMatchObject({ url: `${BASE_URL}/api/cup/c/participants/u`, method: 'DELETE' });
  });

  it('lesingene: en 200 uten det skjermen skal tegne, er ikke noe å tegne', async () => {
    const setup = { id: 'c', status: 'draft', sideAwards: [] };
    respondWith(200, setup);
    await expect(api().fetchCupSetup('c')).resolves.toEqual({ ok: true, view: setup });
    respondWith(200, { id: 'c' });
    await expect(api().fetchCupSetup('c')).resolves.toEqual({ ok: false, reason: 'load_failed' });

    const list = { id: 'c', participants: [], candidates: [] };
    respondWith(200, list);
    await expect(api().fetchCupParticipants('c')).resolves.toEqual({ ok: true, view: list });
    respondWith(200, { id: 'c' });
    await expect(api().fetchCupParticipants('c')).resolves.toEqual({ ok: false, reason: 'load_failed' });
  });

  it.each([
    [401, { error: 'unauthorized' }, 'unauthorized'],
    [403, { error: 'not_manager' }, 'not_manager'],
    [404, {}, 'not_found'],
    [500, {}, 'load_failed'],
  ])('status %i blir en kode', async (status, body, reason) => {
    respondWith(status, body);
    await expect(api().fetchCupParticipants('c')).resolves.toEqual({ ok: false, reason });
  });

  it('cup-lenka: les, meld på og meld av, på samme sti', async () => {
    const view = { decision: 'can_join', cup: { id: 'c' } };
    respondWith(200, view);
    await expect(api().fetchCupJoin('abcd2345')).resolves.toEqual({ ok: true, view });
    expect(sent().url).toBe(`${BASE_URL}/api/cup/join/abcd2345`);

    mockFetch.mockClear();
    respondWith(200, { status: 'joined' });
    await expect(api().joinCup('abcd2345')).resolves.toEqual({ ok: true, status: 'joined' });
    expect(sent().method).toBe('POST');

    mockFetch.mockClear();
    respondWith(200, { status: 'left' });
    await expect(api().leaveCup('abcd2345')).resolves.toEqual({ ok: true, status: 'left' });
    expect(sent().method).toBe('DELETE');
  });

  it('en 200 uten status er ikke en kvittering', async () => {
    respondWith(200, {});
    await expect(api().joinCup('abcd2345')).resolves.toEqual({ ok: false, reason: 'load_failed' });
  });

  it('uten nett går ingenting ut', async () => {
    mockNetwork.online = false;
    await expect(api().joinCup('abcd2345')).resolves.toEqual({ ok: false, reason: 'offline' });
    await expect(api().saveCupPlan('c', PLAN)).resolves.toEqual({ ok: false, reason: 'offline' });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('runden sendes til generate, og serverens egen setning følger med et nei', async () => {
    const body = { setup: { teamBall: [], matches: [], groups: [] }, replaces: ['kort'] };
    respondWith(200, { ok: true });
    await expect(api().saveCupRound('c', body)).resolves.toEqual({ ok: true });
    expect(sent()).toEqual({ url: `${BASE_URL}/api/cup/c/generate`, method: 'POST', body });

    respondWith(409, { error: 'invalid_round_setup', message: 'Runden har ingen matcher. Legg til minst én.' });
    await expect(api().saveCupRound('c', body)).resolves.toEqual({
      ok: false,
      reason: 'invalid_round_setup',
      message: 'Runden har ingen matcher. Legg til minst én.',
    });
    // #3174: antallet delte lenker som er slått av, når noen har byttet gruppe.
    respondWith(200, { ok: true, linksOff: 1 });
    await expect(api().saveCupRound('c', body)).resolves.toEqual({ ok: true, linksOff: 1 });
    respondWith(409, { error: 'round_changed' });
    await expect(api().saveCupRound('c', body)).resolves.toEqual({ ok: false, reason: 'round_changed' });
  });
});
