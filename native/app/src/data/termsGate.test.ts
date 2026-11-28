// native/app/src/data/termsGate.test.ts
// #3019, type A: avgjørelsen bak `TermsGate`, og lagringen av ja-et.
//  1. Husket ja for versjonen → inn, uten å lese.
//  2. Uten nett → inn, uten å lese.
//  3. Godtatt på serveren → inn, og husket.
//  4. Ikke godtatt → spørsmålet.
//  5. Lesingen feiler eller henger → inn.
//  6. En ny versjon spør på nytt, selv med et husket ja for den gamle.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene og må bruke require */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getNetworkStateAsync } from 'expo-network';
import { acceptTerms, fetchTermsAccepted } from './terms';
import { forgetTermsAnswers, rememberTermsAccepted, termsStepFor } from './termsGate';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn() }));
jest.mock('../supabase', () => require('../test/supabaseMock'));

const { queryStub, routeFrom, stepArgs } =
  require('../test/supabaseMock') as typeof import('../test/supabaseMock');

const networkMock = getNetworkStateAsync as jest.Mock;
const USER = 'user-me';

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  networkMock.mockResolvedValue({ isConnected: true });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('termsStepFor', () => {
  it('husket ja → inn, uten å lese og uten å spørre om nettet', async () => {
    await rememberTermsAccepted(USER, 1);
    routeFrom({ terms_acceptances: [] });

    expect(await termsStepFor(USER, { version: 1 })).toBe(false);
    expect(networkMock).not.toHaveBeenCalled();
  });

  it('uten nett → inn, uten å lese', async () => {
    networkMock.mockResolvedValue({ isConnected: false });
    routeFrom({ terms_acceptances: [] });

    expect(await termsStepFor(USER, { version: 1 })).toBe(false);
  });

  it('godtatt på serveren → inn, og neste gang uten å lese', async () => {
    const read = queryStub({ data: { user_id: USER }, error: null });
    routeFrom({ terms_acceptances: [read] });

    expect(await termsStepFor(USER, { version: 1 })).toBe(false);
    expect(stepArgs(read, 'eq')).toEqual([
      ['user_id', USER],
      ['version', 1],
    ]);

    routeFrom({ terms_acceptances: [] });
    expect(await termsStepFor(USER, { version: 1 })).toBe(false);
  });

  it('ikke godtatt → spørsmålet', async () => {
    routeFrom({ terms_acceptances: [queryStub({ data: null, error: null })] });

    expect(await termsStepFor(USER, { version: 1 })).toBe(true);
  });

  it('lesefeil → inn', async () => {
    routeFrom({ terms_acceptances: [queryStub({ data: null, error: { message: 'nede' } })] });

    expect(await termsStepFor(USER, { version: 1 })).toBe(false);
  });

  it('en lesing som henger → inn etter taket', async () => {
    jest.useFakeTimers();
    const hanging = queryStub({ data: null, error: null });
    (hanging as unknown as { then: () => Promise<never> }).then = () => new Promise<never>(() => {});
    routeFrom({ terms_acceptances: [hanging] });

    const answer = termsStepFor(USER, { version: 1, timeoutMs: 50 });
    await jest.advanceTimersByTimeAsync(60);

    await expect(answer).resolves.toBe(false);
  });

  it('en ny versjon spør på nytt', async () => {
    await rememberTermsAccepted(USER, 1);
    routeFrom({ terms_acceptances: [queryStub({ data: null, error: null })] });

    expect(await termsStepFor(USER, { version: 2 })).toBe(true);
  });

  it('forgetTermsAnswers glemmer alle husket ja, og ingenting annet', async () => {
    await rememberTermsAccepted(USER, 1);
    await AsyncStorage.setItem('torny:ai-consent-answered:user-me', '1');

    await forgetTermsAnswers();

    expect(await AsyncStorage.getItem('torny:terms-accepted:v1:user-me')).toBeNull();
    expect(await AsyncStorage.getItem('torny:ai-consent-answered:user-me')).toBe('1');
  });
});

describe('acceptTerms', () => {
  it('setter inn versjonen og leser raden tilbake', async () => {
    const insert = queryStub({ data: [{ user_id: USER }], error: null });
    routeFrom({ terms_acceptances: [insert] });

    await expect(acceptTerms(USER, 1)).resolves.toEqual({ ok: true });
    expect(stepArgs(insert, 'insert')).toEqual([[{ user_id: USER, version: 1 }]]);
  });

  it('en rad som finnes fra før, er et lagret ja', async () => {
    routeFrom({ terms_acceptances: [queryStub({ data: null, error: { code: '23505', message: 'dup' } })] });

    await expect(acceptTerms(USER, 1)).resolves.toEqual({ ok: true });
  });

  it.each([
    [{ data: [], error: null }],
    [{ data: null, error: { code: '42501', message: 'rls' } }],
  ])('%j er ikke lagret', async (result) => {
    routeFrom({ terms_acceptances: [queryStub(result)] });

    await expect(acceptTerms(USER, 1)).resolves.toEqual({ ok: false });
  });
});

describe('fetchTermsAccepted', () => {
  it('kaster ved lesefeil, så porten aldri gjetter', async () => {
    routeFrom({ terms_acceptances: [queryStub({ data: null, error: { message: 'nede' } })] });

    await expect(fetchTermsAccepted(USER, 1)).rejects.toThrow('nede');
  });
});
