// #3199: rutene under /api/sluttspill (Type A). Det serveren svarer blir en typet
// kode, og en liste som ikke kan leses, gir bare fire spillere og ingen rad på Hjem.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { BASE_URL, mockFetch, mockNetwork, requestInit, respondWith, respondWithHtml, useWebRoute } from '../test/webRouteHarness';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('./syncTriggers', () => ({ isDeviceOnline: () => mockNetwork.online }));

describe('rutene under /api/sluttspill', () => {
  useWebRoute();
  const client = () => require('./knockout') as typeof import('./knockout');

  describe('mine sluttspill og størrelsene', () => {
    it('et svar gir begge deler', async () => {
      respondWith(200, { knockouts: [{ id: 'k1' }], sizes: [8, 16] });
      expect(await client().fetchMyKnockouts()).toEqual({ ok: true, knockouts: [{ id: 'k1' }], sizes: [8, 16] });
      expect(mockFetch.mock.calls[0][0]).toBe(`${BASE_URL}/api/sluttspill`);
    });

    it.each([
      ['uten nett', () => { mockNetwork.online = false; }],
      ['en feil på serveren', () => respondWith(500, { error: 'load_failed' })],
      ['et svar som ikke kan leses', () => respondWithHtml(200)],
    ])('%s: ingen sluttspill og ingen flere størrelser', async (_name, arrange) => {
      arrange();
      expect(await client().fetchMyKnockouts()).toEqual({ ok: false, knockouts: [], sizes: [] });
    });
  });

  describe('ett sluttspill', () => {
    it('leses, og et svar uten baller er en feil', async () => {
      respondWith(200, { knockout: { id: 'k1', balls: [] }, canManage: true });
      expect(await client().fetchKnockout('k 1')).toEqual({ ok: true, knockout: { id: 'k1', balls: [] }, canManage: true });
      expect(mockFetch.mock.calls[0][0]).toBe(`${BASE_URL}/api/sluttspill/k%201`);
      respondWith(200, {});
      expect(await client().fetchKnockout('k1')).toEqual({ ok: false, reason: 'load_failed' });
      respondWith(404, { error: 'not_found' });
      expect(await client().fetchKnockout('k1')).toEqual({ ok: false, reason: 'not_found' });
    });
  });

  describe('arrangørens valg', () => {
    const choice = { gameId: 'g', matchId: 'final', winnerUserId: 'eva', shownWinnerUserId: null };

    it('sender valget og sier om resultatet er oppdatert', async () => {
      respondWith(200, { resultUpdated: false });
      expect(await client().awardMatch('k1', choice)).toEqual({ ok: true, resultUpdated: false });
      expect(mockFetch.mock.calls[0][0]).toBe(`${BASE_URL}/api/sluttspill/k1/award`);
      expect(JSON.parse(requestInit().body as string)).toEqual(choice);
    });

    it('et avslag er serverens ord, og et ukjent svar er save_failed', async () => {
      respondWith(409, { error: 'next_round_exists' });
      expect(await client().awardMatch('k1', choice)).toEqual({ ok: false, reason: 'next_round_exists' });
      respondWithHtml(502);
      expect(await client().awardMatch('k1', choice)).toEqual({ ok: false, reason: 'save_failed' });
    });
  });

  describe('et nytt sluttspill', () => {
    const request = {
      id: 'k1', name: 'Vårcupen', tie: 'last_hole_won', draw: 'random', round2For: 'all', allowancePct: 100, eveningReminder: true,
      balls: [], courseId: 'c', teeBoxId: 't', firstTeeOffAt: 'x', intervalMinutes: 10, timezone: 'Europe/Oslo',
    } as const;
    const create = () => client().createKnockout({ ...request, balls: [] });

    it('sender alt i ett kall og får id-en tilbake', async () => {
      respondWith(200, { id: 'k1' });
      expect(await create()).toEqual({ ok: true, id: 'k1' });
      expect(mockFetch.mock.calls[0][0]).toBe(`${BASE_URL}/api/sluttspill`);
      expect(requestInit().method).toBe('POST');
      expect(JSON.parse(requestInit().body as string)).toEqual(request);
    });

    it('avslaget sier hvem det gjelder, og uten nett sier det det', async () => {
      respondWith(403, { error: 'player_not_allowed', userIds: ['geir'] });
      expect(await create()).toEqual({ ok: false, reason: 'player_not_allowed', userIds: ['geir'], balls: [] });
      respondWithHtml(502);
      expect(await create()).toMatchObject({ ok: false, reason: 'save_failed' });
      mockNetwork.online = false;
      expect(await create()).toEqual({ ok: false, reason: 'offline', userIds: [], balls: [] });
    });
  });

  describe('runde 2', () => {
    const plan = { balls: [['a', 'b', 'c', 'd']], courseId: 'c', teeBoxId: 't', firstTeeOffAt: 'x', intervalMinutes: 10, timezone: 'Europe/Oslo' } as const;

    it('svaret sier hvilke baller som bare har gjester', async () => {
      respondWith(200, { guestOnlyBalls: [2] });
      expect(await client().setUpRound2('k1', { ...plan, balls: [['a', 'b', 'c', 'd']] })).toEqual({ ok: true, guestOnlyBalls: [2] });
      expect(mockFetch.mock.calls[0][0]).toBe(`${BASE_URL}/api/sluttspill/k1/next-round`);
    });

    it('avslaget sier hvem eller hvilke baller det gjelder', async () => {
      respondWith(409, { error: 'pick_another', userIds: ['geir'] });
      expect(await client().setUpRound2('k1', { ...plan, balls: [] })).toEqual({ ok: false, reason: 'pick_another', userIds: ['geir'], balls: [] });
      respondWith(409, { error: 'round1_not_done', balls: [1] });
      expect(await client().setUpRound2('k1', { ...plan, balls: [] })).toEqual({ ok: false, reason: 'round1_not_done', userIds: [], balls: [1] });
    });
  });
});
