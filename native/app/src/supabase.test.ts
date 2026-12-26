// native/app/src/supabase.test.ts
// #1954 D2: den ekte klienten, med et nett som henger.
//
// Alle andre suiter mocker `./supabase` (se test/supabaseMock.ts). Her er det
// klienten selv som er under test: at tidstaket faktisk sitter i
// `createClient`, og at feilen supabase-js lager av det, leses som nett der
// appen leser den. Uten taket svarte hverken RPC-en eller kodesjekken noen
// gang, og «Lever scorekort» sto på «Synker slag …».
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() */
import { REQUEST_TIMEOUT_MS } from './data/timedFetch';
import { serveBackend, signInFor, storeSignIn, useHangingNetwork } from './test/harness';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);

type Client = typeof import('./supabase');

describe('supabase-klienten med et nett som henger (#1954 D2)', () => {
  const { untilSent } = useHangingNetwork();

  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('en RPC som henger, svarer med en nettfeil etter taket', async () => {
    await storeSignIn(signInFor('user-1'));
    const { supabase } = require('./supabase') as Client;
    let reply: { error: { message: string } | null } | null = null;
    void supabase
      .rpc('upsert_score_if_newer', {
        p_game_id: 'game-1',
        p_user_id: 'user-1',
        p_hole_number: 1,
        p_strokes: 4,
        p_entered_by: 'user-1',
        p_client_updated_at: '2026-10-21T10:00:00.000Z',
        p_putts: 0,
      })
      .then((r) => {
        reply = r;
      });
    await untilSent();

    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(reply).not.toBeNull();
    const { syncRetryDecision } = require('../../../lib/sync/classifyError') as typeof import('../../../lib/sync/classifyError');
    const message = reply!.error!.message;
    expect(message).toMatch(/network request failed/i);
    // Køen prøver igjen, aldri karantene.
    expect(syncRetryDecision({ attemptCount: 99, errorMessage: message })).toBe('retry');
  });

  it('kodesjekken som når taket, sier «sjekk nettet», ikke «feil kode»', async () => {
    const { supabase } = require('./supabase') as Client;
    let reply: { error: { message?: string; code?: string } | null } | null = null;
    void supabase.auth
      .verifyOtp({ email: 'spiller@example.com', token: '12345678', type: 'email' })
      .then((r) => {
        reply = r;
      });
    await untilSent();

    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(reply).not.toBeNull();
    const { classifyVerifyError } = require('./lib/loginCopy') as typeof import('./lib/loginCopy');
    expect(classifyVerifyError(reply!.error!)).toBe('network');
  });
});

describe('et databasekall bærer spillerens innlogging (#3044)', () => {
  const network = useHangingNetwork();

  beforeEach(() => {
    jest.resetModules();
  });

  /** `fetch`-en appen gir klienten: hvert kall til databasen går gjennom den. */
  function clientFetch(): typeof fetch {
    const createClient = jest.spyOn(
      require('@supabase/supabase-js') as typeof import('@supabase/supabase-js'),
      'createClient',
    );
    require('./supabase');
    return createClient.mock.calls[0][2]!.global!.fetch!;
  }

  const REST = 'https://staging.example/rest/v1/games?select=id';

  it.each([
    ['uten Authorization', {}],
    ['med den offentlige nøkkelen', { Authorization: 'Bearer anon-key' }],
  ])('%s når kallet aldri nettet, og leses som nett', async (_name, headers) => {
    const { databaseCalls } = serveBackend(network.fetch(), () => 'renews');
    const { isNetworkFailureMessage } = require('./data/timedFetch') as typeof import('./data/timedFetch');
    const { syncRetryDecision } = require('../../../lib/sync/classifyError') as typeof import('../../../lib/sync/classifyError');

    const err = await clientFetch()(REST, { headers }).then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(err).toBeInstanceOf(TypeError);
    const { message } = err as TypeError;
    expect(isNetworkFailureMessage(message)).toBe(true);
    expect(syncRetryDecision({ attemptCount: 100, errorMessage: message })).toBe('retry');
    expect(databaseCalls()).toEqual([]);
  });

  it('spillerens eget kall går fram uendret, og et kall til innloggingen stoppes aldri', async () => {
    serveBackend(network.fetch(), () => 'down');
    const init = { method: 'POST', body: '{}', headers: { Authorization: 'Bearer token-kari', Prefer: 'return=minimal' } };
    await clientFetch()(REST, init);
    expect(network.fetch()).toHaveBeenLastCalledWith(REST, { ...init, signal: expect.anything() });

    const auth = 'https://staging.example/auth/v1/otp';
    expect((await clientFetch()(auth, { headers: { Authorization: 'Bearer anon-key' } })).status).toBe(503);
  });

  it('en innlogging med kode som får 429, gir skjermen serverens eget svar', async () => {
    serveBackend(network.fetch(), () => 'busy');
    const { supabase } = require('./supabase') as Client;
    const { error } = await supabase.auth.verifyOtp({ email: 'kari@example.com', token: '12345678', type: 'email' });
    expect(error).toMatchObject({ name: 'AuthApiError', status: 429, message: 'Request rate limit reached' });
  });
});
