// native/app/src/data/submitCard.test.ts
// Native #1918, #2215, #2200: leveringen sett fra appen, solo, lag og flighten.
//
// Suiten har ett tyngdepunkt: **at et svar aldri blir til noe annet enn det det
// var.** Leveringen låser kortet (for HELE laget i et lagformat) og sender varsel
// videre, og spilleren handler på det appen sier — så en 422 som leses som «det
// gikk fint» sender hen videre i troen på at runden er levert, mens kortet
// fortsatt står ulevert. Derfor er hver status-gren låst, hver for seg.
//
// Det som IKKE testes her: vakt-rekkefølgen som sådan (den er `webApi.ts` sin,
// og `account.test.ts` låser den for den andre ruta), regelen om hva en levering
// ER (den bor i `lib/games/submitScorecardCore.ts` og testes der) og hvilke
// setninger kodene betyr (`lib/actionFeedback.test.ts`). Denne fila kjenner bare
// koder.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import {
  BASE_URL,
  GAME_ID,
  TOKEN,
  auth,
  mockFetch,
  mockNetwork,
  requestInit,
  respondWith,
  respondWithHtml,
  useWebRoute,
} from '../test/webRouteHarness';

jest.mock('../supabase', () => require('../test/supabaseMock'));

// Nett-bryteren bor i riggen og MÅ importeres statisk (se webRouteHarness.ts).
jest.mock('./syncTriggers', () => ({
  isDeviceOnline: () => mockNetwork.online,
}));

const SUBMIT_URL = `${BASE_URL}/api/games/${GAME_ID}/submit-team`;

type SubmitCard = typeof import('./submitCard');

function submitCard(): SubmitCard {
  return require('./submitCard') as SubmitCard;
}

describe('levering', () => {
  useWebRoute();

  it('leverer med POST og Bearer-token, uten kropp og uten query', async () => {
    respondWith(200, { submitted: 2, alreadySubmitted: false });

    expect(await submitCard().submitCard(GAME_ID)).toEqual({
      ok: true,
      alreadySubmitted: false,
      alsoDelivered: 0,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    // Eksakt URL: spillet identifiseres av STIEN, spilleren av tokenet. Sender
    // appen aldri en id i en kropp eller query, finnes det ingen id å forveksle
    // med en annens.
    expect(mockFetch.mock.calls[0][0]).toBe(SUBMIT_URL);
    const init = requestInit();
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${TOKEN}`,
    );
    expect(init.body).toBeUndefined();
  });

  it('leverer et solo-kort på samme sti — kjernen avgjør formen, ikke appen (#2215)', async () => {
    // Fram til #2215 skrev solo-greina rett i basen og hoppet over varslene.
    // Nå går den samme veien som laget: samme sti, samme tomme kropp. Om kortet
    // er et lagkort, avgjør `submitScorecardCore` ut fra formatet.
    respondWith(200, { submitted: 1, alreadySubmitted: false });

    expect(await submitCard().submitCard(GAME_ID)).toEqual({
      ok: true,
      alreadySubmitted: false,
      alsoDelivered: 0,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe(SUBMIT_URL);
    expect(requestInit().body).toBeUndefined();
  });

  it('sender makkerne i `alsoFor` på samme sti, ikke på en egen (#2200)', async () => {
    // Én vei inn: den som fører, leverer makkernes kort med det samme kallet.
    // Kroppen bærer bare id-ene, og serveren snevrer dem inn med sin egen regel.
    respondWith(200, { submitted: 3, alreadySubmitted: false, alsoDelivered: 2 });

    expect(await submitCard().submitCard(GAME_ID, ['mate-a', 'mate-b'])).toEqual({
      ok: true,
      alreadySubmitted: false,
      alsoDelivered: 2,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe(SUBMIT_URL);
    const init = requestInit();
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual({ alsoFor: ['mate-a', 'mate-b'] });
  });

  it('sender med hvilke kort som er godtatt med tomme hull (#3174)', async () => {
    respondWith(200, { submitted: 1, alreadySubmitted: false, alsoDelivered: 1 });
    await submitCard().submitCard(GAME_ID, ['gjest'], undefined, ['gjest']);
    expect(JSON.parse(String(requestInit().body))).toEqual({ alsoFor: ['gjest'], emptyHolesOk: ['gjest'] });
  });

  it('sender ingen kropp når lista er tom', async () => {
    // Ruta leser «ingen kropp» som egen levering. Å sende `{ alsoFor: [] }`
    // ville vært det samme, men da hadde to former betydd én ting.
    respondWith(200, { submitted: 1, alreadySubmitted: false, alsoDelivered: 0 });

    await submitCard().submitCard(GAME_ID, []);
    expect(requestInit().body).toBeUndefined();
  });

  it('er levert selv om svaret ikke sa hvilken vei det gikk', async () => {
    // 200 er kvitteringen; `alreadySubmitted` er informasjon. Mangler feltet,
    // faller det til `false` — å kalle en fullført levering mislykket fordi et
    // ordlyds-felt manglet, forteller spilleren det motsatte av det som skjedde.
    respondWith(200, {});

    expect(await submitCard().submitCard(GAME_ID)).toEqual({
      ok: true,
      alreadySubmitted: false,
      alsoDelivered: 0,
    });
  });

  it('sier ifra når kortet alt sto som levert', async () => {
    // Et dobbelttrykk, eller makkeren rakk det først: UPDATE-en traff 0 rader,
    // og det ER det lovlige utfallet. Fortsatt suksess.
    respondWith(200, { submitted: 0, alreadySubmitted: true });

    expect(await submitCard().submitCard(GAME_ID)).toEqual({
      ok: true,
      alreadySubmitted: true,
      alsoDelivered: 0,
    });
  });

  it.each([
    [400, 'bad_request'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'not_active'],
    // #2580: someone on the team lacks tee shots («Hvem sitt utslag»).
    [412, 'tee_shots_short'],
    [422, 'withdrawn'],
    [500, 'submit_failed'],
  ])('oversetter %i til %s', async (status, reason) => {
    respondWith(status, { error: reason });

    expect(await submitCard().submitCard(GAME_ID)).toEqual({ ok: false, reason });
  });

  it('holder på statusen selv når kroppen er uleselig', async () => {
    // En 409 fra et lag foran appen vår kan være HTML. Statusen er allerede
    // lest, så et uleselig svar skal ikke bli en ANNEN feil enn den sier.
    respondWithHtml(409);

    expect(await submitCard().submitCard(GAME_ID)).toEqual({
      ok: false,
      reason: 'not_active',
    });
  });

  it('leverer ikke uten nett', async () => {
    mockNetwork.online = false;

    expect(await submitCard().submitCard(GAME_ID)).toEqual({
      ok: false,
      reason: 'offline',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('sier ifra når server-adressen mangler i bygget', async () => {
    delete process.env.EXPO_PUBLIC_WEB_BASE_URL;

    expect(await submitCard().submitCard(GAME_ID)).toEqual({
      ok: false,
      reason: 'no-web-base-url',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('sender ikke et kall uten sesjon', async () => {
    auth().getSession.mockResolvedValue({ data: { session: null } });

    expect(await submitCard().submitCard(GAME_ID)).toEqual({
      ok: false,
      reason: 'unauthorized',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('svarer network når kallet aldri kom fram', async () => {
    mockFetch.mockRejectedValue(new Error('Network request failed'));
    jest.spyOn(console, 'error').mockImplementation(() => {});

    expect(await submitCard().submitCard(GAME_ID)).toEqual({
      ok: false,
      reason: 'network',
    });
  });
});
