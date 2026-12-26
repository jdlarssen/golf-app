// native/app/src/data/leagueSurvey.test.ts
// #3044: hva appen gjør med hvert svar ruta kan gi (Type A). Reglene er testet i
// `lib/league/submitSurveyCore.test.ts` og rutetesten.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { BASE_URL, TOKEN, mockFetch, mockNetwork, requestInit, respondWith, respondWithHtml, useWebRoute } from '../test/webRouteHarness';

jest.mock('../supabase', () => require('../test/supabaseMock'));
// Nett-bryteren bor i riggen og MÅ importeres statisk (se webRouteHarness.ts).
jest.mock('./syncTriggers', () => ({ isDeviceOnline: () => mockNetwork.online }));

const data = () => require('./leagueSurvey') as typeof import('./leagueSurvey');
const URL = `${BASE_URL}/api/liga/l1/sporreskjema`;
const PAGE = { leagueName: 'Vinterligaen', state: 'open', closesAt: '2027-04-11T21:59:59.000Z' };

describe('fetchLeagueSurvey', () => {
  useWebRoute();

  it('leser tilstanden med GET og token', async () => {
    respondWith(200, PAGE);
    expect(await data().fetchLeagueSurvey('l1')).toEqual({ ok: true, survey: PAGE });
    expect(mockFetch).toHaveBeenCalledWith(URL, expect.objectContaining({ method: 'GET' }));
    expect((requestInit().headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it.each([
    [401, 'unauthorized'],
    [404, 'not_found'],
    [500, 'load_failed'],
  ])('oversetter %i til %s', async (status, reason) => {
    respondWith(status, { error: 'whatever' });
    expect(await data().fetchLeagueSurvey('l1')).toEqual({ ok: false, reason });
  });

  it.each([[{ ...PAGE, state: 'ukjent' }], [{ ...PAGE, leagueName: undefined }], [{}]])(
    'en 200 som ikke er et skjema, er en feil',
    async (body) => {
      respondWith(200, body);
      expect(await data().fetchLeagueSurvey('l1')).toEqual({ ok: false, reason: 'load_failed' });
    },
  );
});

describe('sendLeagueSurvey', () => {
  useWebRoute();
  const answers = { league_satisfaction: 4, league_better: 'Lengre frist' };

  it('sender bare svarene, aldri hvem du er', async () => {
    respondWith(200, { ok: true });
    expect(await data().sendLeagueSurvey('l1', answers)).toEqual({ ok: true, alreadyAnswered: false });
    expect(mockFetch).toHaveBeenCalledWith(URL, expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(requestInit().body as string)).toEqual({ answers });
  });

  it.each([
    [409, 'already_answered', { ok: true, alreadyAnswered: true }],
    [409, 'closed', { ok: false, reason: 'closed' }],
    [404, 'not_found', { ok: false, reason: 'not_participant' }],
    [409, 'noe_nytt', { ok: false, reason: 'save_failed' }],
    [400, 'invalid', { ok: false, reason: 'save_failed' }],
    [401, 'unauthorized', { ok: false, reason: 'unauthorized' }],
    [500, 'save_failed', { ok: false, reason: 'save_failed' }],
  ])('%i %s', async (status, error, expected) => {
    respondWith(status, { error });
    expect(await data().sendLeagueSurvey('l1', answers)).toEqual(expected);
  });

  it('en feilside som ikke er JSON, er ikke lagret', async () => {
    respondWithHtml(502);
    expect(await data().sendLeagueSurvey('l1', answers)).toEqual({ ok: false, reason: 'save_failed' });
  });

  it('uten nett sendes ingenting', async () => {
    mockNetwork.online = false;
    expect(await data().sendLeagueSurvey('l1', answers)).toEqual({ ok: false, reason: 'offline' });
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('claimSurveyOpening', () => {
  useWebRoute();

  it.each([true, false])('gir serverens svar: %s', async (open) => {
    respondWith(200, { open });
    expect(await data().claimSurveyOpening('l1')).toBe(open);
    expect(mockFetch).toHaveBeenCalledWith(`${URL}/vist`, expect.objectContaining({ method: 'POST' }));
  });

  it.each([401, 404, 500])('%i er nei', async (status) => {
    respondWith(status, { error: 'whatever', open: true });
    expect(await data().claimSurveyOpening('l1')).toBe(false);
  });

  it('uten nett er det nei, og ingenting sendes', async () => {
    mockNetwork.online = false;
    expect(await data().claimSurveyOpening('l1')).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
