// native/app/src/data/startSession.test.ts
// #3044: hvem appen åpner seg som. Klienten er ekte, og bare `fetch` er byttet, så
// testene feiler også hvis biblioteket endrer nøkkelen, formatet eller hendelsene.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import {
  SIGN_IN_KEY,
  serveBackend,
  signInFor,
  storeSignIn,
  useHangingNetwork,
  type RenewalReply,
} from '../test/harness';
import type { StartSession } from './startSession';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);

const KARI: StartSession = { player: { userId: 'kari', email: 'kari@example.com' }, storedBeforeStart: true };
const NOBODY: StartSession = { player: null, storedBeforeStart: false };

describe('startsvaret (#3044)', () => {
  const network = useHangingNetwork();
  let reply: RenewalReply;
  let answers: StartSession[];

  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers({ now: new Date('2026-12-27T10:00:00.000Z') });
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    reply = 'hangs';
    answers = [];
    serveBackend(network.fetch(), () => reply);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  function start(): void {
    const { watchSession } = require('./startSession') as typeof import('./startSession');
    watchSession((answer) => answers.push(answer));
  }
  const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);
  const storage = () =>
    (require('@react-native-async-storage/async-storage') as typeof import('@react-native-async-storage/async-storage'))
      .default;
  const stored = async () => JSON.parse((await storage().getItem(SIGN_IN_KEY)) ?? 'null') as ReturnType<typeof signInFor> | null;

  it.each<[string, RenewalReply]>([
    ['feiler straks på nettet', 'offline'],
    ['henger', 'hangs'],
    ['får 503', 'down'],
    ['får 429', 'busy'],
  ])('fornyelsen %s: etter 3 sekunder er spilleren den som ligger på telefonen', async (_name, answer) => {
    reply = answer;
    await storeSignIn(signInFor('kari', -60));
    start();
    await wait(2_999);
    expect(answers).toEqual([]);
    await wait(1);
    expect(answers).toEqual([KARI]);
    await wait(50_000);
    expect(answers).toEqual([KARI]);
    expect((await stored())?.user.id).toBe('kari');
  });

  it('uten en lagret innlogging kommer svaret uten venting og uten nettkall', async () => {
    start();
    await wait(0);
    expect(answers).toEqual([NOBODY]);
    expect(network.fetch()).not.toHaveBeenCalled();
  });

  it.each<[string, () => unknown]>([
    ['ikke er JSON', () => '{"access_token":'],
    ['er utløpt og mangler bruker', () => ({ ...signInFor('kari', -60), user: undefined })],
    ['er gyldig og mangler bruker', () => ({ ...signInFor('kari'), user: undefined })],
  ])('en verdi som %s, gir ingen spiller innen 3 sekunder', async (_name, value) => {
    await storeSignIn(value());
    start();
    await wait(3_000);
    expect(answers).toEqual([{ player: null, storedBeforeStart: true }]);
  });

  it('kan ikke lageret leses, er svaret ingen spiller, og en innlogging regnes som lagret', async () => {
    // Bibliotekets egne lesinger henger, og startens lesing feiler.
    const read = jest.spyOn(storage(), 'getItem').mockReturnValue(new Promise(() => {}));
    start();
    await wait(2_999);
    read.mockRejectedValue(new Error('lageret svarer ikke'));
    await wait(1);
    expect(answers).toEqual([{ player: null, storedBeforeStart: true }]);
  });

  it('en gyldig innlogging trenger ikke nettet, og hvert svar sier at den lå der', async () => {
    await storeSignIn(signInFor('kari'));
    start();
    await wait(0);
    expect(answers.length).toBeGreaterThan(0);
    await wait(3_000);
    expect(new Set(answers.map((answer) => JSON.stringify(answer)))).toEqual(new Set([JSON.stringify(KARI)]));
  });

  it.each([
    ['før grensen', 0],
    ['etter grensen', 5_000],
  ])('fornyelsen lykkes %s: samme spiller i hvert svar', async (_name, afterMs) => {
    reply = afterMs === 0 ? 'renews' : 'down';
    await storeSignIn(signInFor('kari', -60));
    start();
    await wait(afterMs);
    reply = 'renews';
    await wait(20_000);
    expect(new Set(answers.map((answer) => JSON.stringify(answer)))).toEqual(new Set([JSON.stringify(KARI)]));
    // Verdien biblioteket selv lagret, har nøkkelen og feltet starten leser.
    expect(await stored()).toMatchObject({ user: { id: 'kari' } });
    expect((await stored())!.expires_at * 1000).toBeGreaterThan(Date.now());
  });

  it.each([0, 3_000, 5_000])('serveren avviser innloggingen etter %i ms: siste svar er ingen spiller', async (afterMs) => {
    const { fetch } = network;
    fetch().mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, afterMs));
      return new Response('{"code":"refresh_token_not_found","message":"Invalid Refresh Token"}', { status: 400 });
    });
    await storeSignIn(signInFor('kari', -60));
    start();
    await wait(10_000);
    expect(answers.at(-1)).toEqual(NOBODY);
    expect(await stored()).toBeNull();
  });

  it('en hendelse går foran startsvaret: avvist mens telefonen leser den lagrede innloggingen', async () => {
    let read: (value: string) => void = () => undefined;
    network.fetch().mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 3_500));
      return new Response('{"code":"refresh_token_not_found","message":"Invalid Refresh Token"}', { status: 400 });
    });
    await storeSignIn(signInFor('kari', -60));
    const before = (await storage().getItem(SIGN_IN_KEY))!;
    start();
    await wait(2_999);
    const getItem = jest.spyOn(storage(), 'getItem').mockReturnValueOnce(new Promise((resolve) => (read = resolve)));
    await wait(1);
    expect(getItem).toHaveBeenCalledTimes(1);
    await wait(2_000);
    expect(answers).toEqual([NOBODY]);
    read(before);
    await wait(0);
    expect(answers).toEqual([NOBODY]);
  });

  it('spilleren er den innloggingen gjelder, ikke den telefonen sist hørte til', async () => {
    const { LOCAL_DATA_OWNER_KEY } = require('./localOwner') as typeof import('./localOwner');
    await storage().setItem(LOCAL_DATA_OWNER_KEY, 'kari');
    await storeSignIn(signInFor('ola', -60));
    start();
    await wait(3_000);
    expect(answers.map((answer) => answer.player?.userId)).toEqual(['ola']);
  });

  it.each<[string, () => Promise<void>, number]>([
    ['appen åpnet fra den lagrede innloggingen', () => storeSignIn(signInFor('kari', -60)), 1],
    [
      'et databasekall ble stoppet i en åpen app',
      async () => {
        await storeSignIn(signInFor('kari', 120));
        start();
        await wait(121_000);
        const { supabase } = require('../supabase') as typeof import('../supabase');
        void supabase.from('games').select('id').then(() => undefined);
        await wait(60_000);
      },
      1,
    ],
    [
      'en skjerm som bare spør hvem spilleren er, fant ingen',
      async () => {
        await storeSignIn(signInFor('kari', 120));
        start();
        await wait(121_000);
        const { currentDeviceUserId } = require('../supabase') as typeof import('../supabase');
        const asked = currentDeviceUserId();
        await wait(60_000);
        expect(await asked).toBeNull();
      },
      1,
    ],
    [
      'en skjerm som spør hvem spilleren er, fant spilleren',
      async () => {
        await storeSignIn(signInFor('kari', 120));
        start();
        await wait(1_000);
        const { currentDeviceUserId } = require('../supabase') as typeof import('../supabase');
        expect(await currentDeviceUserId()).toBe('kari');
        await wait(180_000);
      },
      0,
    ],
    ['ingenting var brutt', () => storeSignIn(signInFor('kari', 120)), 0],
  ])('%s, og så fornyes innloggingen: riktig antall beskjeder', async (_name, breakIt, expected) => {
    reply = expected === 0 ? 'renews' : 'down';
    const { addSignInRenewedListener } = require('./signInRenewal') as typeof import('./signInRenewal');
    const renewed = jest.fn();
    addSignInRenewedListener(renewed);
    await breakIt();
    if (answers.length === 0) start();
    await wait(3_000);
    expect(answers.at(-1)).toEqual(KARI);
    expect(renewed).not.toHaveBeenCalled();

    reply = 'renews';
    await wait(200_000);
    expect((await stored())!.expires_at * 1000).toBeGreaterThan(Date.now());
    expect(renewed).toHaveBeenCalledTimes(expected);
  });

  it('starten leser nøkkelen klienten selv bruker', () => {
    const { supabase } = require('../supabase') as typeof import('../supabase');
    expect(supabase.auth['storageKey']).toBe('sb-staging-auth-token');
    expect(SIGN_IN_KEY).toBe('sb-staging-auth-token');
  });
});
