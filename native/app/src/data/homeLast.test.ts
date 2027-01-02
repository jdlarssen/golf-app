// #3199: det Hjem sist visste om spilleren og sluttspillene, lest fra den ekte
// sqlite-mocken. Samme vakt som hjem-lista (#1877): det som hører til én spiller, skal
// aldri ligge klart til den neste på telefonen.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { useFreshModules } from '../test/harness';

jest.mock('../supabase', () => require('../test/supabaseMock'));

const last = () => require('./homeLast') as typeof import('./homeLast');
const mocks = () => require('../test/supabaseMock') as typeof import('../test/supabaseMock');
const db = () => require('./db') as typeof import('./db');

const PROFILE = { name: 'Sigrid Berg', hcpIndex: 12.4, handicapUpdatedAt: '2026-12-20T10:00:00.000Z' };

describe('homeLast', () => {
  useFreshModules();

  it('det som er lagret, kommer tilbake til samme spiller, og de to svarene holdes fra hverandre', async () => {
    mocks().currentDeviceUserId.mockResolvedValue('me');
    expect(await last().loadHomeLast('profile', 'me')).toBeUndefined();

    await last().keepHomeLast('profile', 'me', PROFILE);
    await last().keepHomeLast('knockouts', 'me', []);
    expect(await last().loadHomeLast('profile', 'me')).toEqual(PROFILE);
    expect(await last().loadHomeLast('knockouts', 'me')).toEqual([]);
    expect(await last().loadHomeLast('profile', 'en-annen')).toBeUndefined();
  });

  it('bare det Hjem viser av profilen, legges på telefonen', async () => {
    mocks().currentDeviceUserId.mockResolvedValue('me');
    const whole = { ...PROFILE, gender: 'ladies', isAdmin: true };
    await last().keepHomeLast('profile', 'me', whole);
    expect(await last().loadHomeLast('profile', 'me')).toEqual(PROFILE);
  });

  it.each([null, 'neste-spiller'])('et svar som lander når innloggingen er %s, lagres ikke', async (now) => {
    mocks().currentDeviceUserId.mockResolvedValue(now);
    await last().keepHomeLast('profile', 'me', PROFILE);
    expect(await last().loadHomeLast('profile', 'me')).toBeUndefined();
  });

  it('en rad som ikke lar seg lese, er som ingen rad', async () => {
    mocks().currentDeviceUserId.mockResolvedValue('me');
    const { getDb, putCacheEntry } = db();
    for (const payload of ['{', '{"v":0,"userId":"me","value":{}}']) {
      await putCacheEntry(await getDb(), { key: 'home-profile', payload, fetchedAt: '2026-12-20T10:00:00.000Z' });
      expect(await last().loadHomeLast('profile', 'me')).toBeUndefined();
    }
  });
});
