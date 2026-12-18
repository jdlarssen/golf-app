// Native N3 (#1825): stand-in for `src/supabase.ts` i testene.
//
// Den ekte modulen kaster uten `EXPO_PUBLIC_SUPABASE_*` og kobler seg på
// `AppState` ved import, så hver suite som drar inn datalaget mocker den:
//
//   jest.mock('../supabase', () => require('../test/supabaseMock'));
//
// Tilstanden ligger på modulnivå, så etter `jest.resetModules()` må testen
// hente den på nytt med `await import('../test/supabaseMock')` — da er det den
// samme instansen koden under test skriver mot.

export interface StubResult {
  data: unknown;
  /**
   * `code` er PostgRESTs SQLSTATE. Den er med fordi grensen faktisk sender den,
   * og fordi `42501` (RLS nektet) og alt annet (nettbrudd, constraint) fortjener
   * hver sin melding til spilleren — et mock uten feltet kunne ikke uttrykt det.
   */
  error: { message: string; code?: string } | null;
  /** `select(…, { count: 'exact', head: true })` svarer med antallet her (#3097). */
  count?: number | null;
}

export interface RecordedStep {
  method: string;
  args: unknown[];
}

/**
 * En PostgREST-lignende builder: alt kjeder, og await-en gir `result`.
 * `steps` er kvitteringen — testene asserter på filtrene og patchen som ble
 * sendt (at `submitted_at IS NULL`-filteret faktisk står der ER kontrakten).
 */
export interface QueryStub extends PromiseLike<StubResult> {
  steps: RecordedStep[];
}

const CHAIN_METHODS = [
  'select',
  'insert',
  'update',
  'upsert',
  'delete',
  'eq',
  'neq',
  'is',
  'not',
  'in',
  'or',
  'lte',
  'gte',
  'order',
  'limit',
  'range',
  'returns',
  'single',
  'maybeSingle',
  'abortSignal',
  'retry',
] as const;

export function queryStub(result: StubResult): QueryStub {
  const steps: RecordedStep[] = [];
  const stub: Record<string, unknown> = {
    steps,
    then: (
      onFulfilled?: ((value: StubResult) => unknown) | null,
      onRejected?: ((reason: unknown) => unknown) | null,
    ) => Promise.resolve(result).then(onFulfilled, onRejected),
  };
  for (const method of CHAIN_METHODS) {
    stub[method] = (...args: unknown[]) => {
      steps.push({ method, args });
      return stub;
    };
  }
  return stub as unknown as QueryStub;
}

/** Finn argumentene et bestemt kjede-ledd ble kalt med. */
export function stepArgs(stub: QueryStub, method: string): unknown[][] {
  return stub.steps.filter((s) => s.method === method).map((s) => s.args);
}

/**
 * Ruter `supabase.from(table)` til forhåndsriggede svar, ett per kall i
 * rekkefølge. En spørring ingen har rigget kaster — en handling som fyrer en
 * uventet DB-runde skal falle med en tydelig melding, ikke gå videre på
 * `undefined`.
 */
export function routeFrom(plan: Record<string, QueryStub[]>): void {
  const remaining = new Map<string, QueryStub[]>(
    Object.entries(plan).map(([table, stubs]) => [table, [...stubs]]),
  );
  supabase.from.mockImplementation((table: string) => {
    const next = remaining.get(table)?.shift();
    if (!next) {
      throw new Error(`supabaseMock: uventet spørring mot «${table}»`);
    }
    return next;
  });
}

/**
 * En realtime-kanal slik datalaget ser den: `on` kjeder, og `subscribe` lagrer
 * statuscallbacken så testen kan fyre `SUBSCRIBED`/`CHANNEL_ERROR` selv.
 * `bindings` tar vare på `on`-argumentene (#2219): filteret er kontrakten, og
 * handleren er det testen fyrer en payload mot.
 */
export interface FakeRealtimeChannel {
  topic: string;
  status: ((status: string) => void) | null;
  bindings: unknown[][];
  on: (...args: unknown[]) => FakeRealtimeChannel;
  subscribe: (callback?: (status: string) => void) => FakeRealtimeChannel;
}

/**
 * Kanalene som lever nå, eldste først. Kom til med #2093: gjenoppkoblingen er
 * en regel om statusoverganger, og den kan bare testes når testen eier dem.
 */
export const realtimeChannels: FakeRealtimeChannel[] = [];

/**
 * `auth` kom til med konto-sletting (#1876): den er den første flyten der
 * datalaget selv rører sesjonen — henter Bearer-tokenet før kallet og logger ut
 * lokalt etterpå. Tillegget er rent additivt, så suitene som bare bruker `rpc`
 * og `from` merker ingenting.
 */
export const supabase: {
  rpc: jest.Mock;
  from: jest.Mock;
  realtime: { setAuth: jest.Mock };
  channel: jest.Mock;
  removeChannel: jest.Mock;
  auth: {
    getSession: jest.Mock;
    signOut: jest.Mock;
    signInWithOtp: jest.Mock;
    verifyOtp: jest.Mock;
    signInWithPassword: jest.Mock;
    onAuthStateChange: jest.Mock;
  };
} = {
  rpc: jest.fn(),
  from: jest.fn(),
  realtime: { setAuth: jest.fn(async () => undefined) },
  channel: jest.fn((topic: string) => {
    const channel: FakeRealtimeChannel = {
      topic,
      status: null,
      bindings: [],
      on: (...args: unknown[]) => {
        channel.bindings.push(args);
        return channel;
      },
      subscribe: (callback) => {
        channel.status = callback ?? null;
        return channel;
      },
    };
    realtimeChannels.push(channel);
    return channel;
  }),
  removeChannel: jest.fn(async (channel: FakeRealtimeChannel) => {
    const index = realtimeChannels.indexOf(channel);
    if (index >= 0) realtimeChannels.splice(index, 1);
    return 'ok';
  }),
  auth: {
    getSession: jest.fn(),
    signOut: jest.fn(),
    // Innloggingsskjermens tre veier inn (#1954 P1b la til passord-veien).
    // Rene stubber: hver test rigger svaret den trenger.
    signInWithOtp: jest.fn(),
    verifyOtp: jest.fn(),
    signInWithPassword: jest.fn(),
    onAuthStateChange: jest.fn((callback: (event: string) => void) => {
      authListeners.add(callback);
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              authListeners.delete(callback);
            },
          },
        },
      };
    }),
  },
};

/**
 * Abonnentene på `onAuthStateChange`.
 *
 * Kom til med #1877: utloggingen kan ikke avgjøre ut fra `signOut()`s
 * returverdi alene om den lokale sesjonen faktisk ble borte — auth-js svarer
 * med `{ error }` både når den ryddet sesjonen og når den lot den stå.
 * `SIGNED_OUT` er det ene signalet som skiller dem, så testene må kunne fyre
 * det (eller la være).
 */
const authListeners = new Set<(event: string) => void>();

/**
 * Fyr et auth-event mot alle abonnenter — det den ekte klienten gjør inne i
 * `signOut()` når sesjonen faktisk fjernes. Kalles fra en `signOut`-stub som
 * skal etterligne «sesjonen ble ryddet, og SÅ kom feilen».
 */
export function emitAuthEvent(event: string): void {
  for (const listener of authListeners) listener(event);
}

export const currentDeviceUserId: jest.Mock<Promise<string | null>, []> =
  jest.fn(async () => null);
