// #2201 PR 2: skjermene i appen merker det du har sett som lest, som webben.
// Hooken merker én gang per gang skjermen vises, og aldri to ganger samtidig.
// Kallertesten under viser at hver skjerm ber om sin egen flate.
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { act, renderHook } from '@testing-library/react-native';
import type { VisitSurface } from '../../../../lib/notifications/readOnVisit';
import { useMarkVisitRead } from './useMarkVisitRead';

// Fokus kommer fra navigasjonen. Testen eier det: `focus()` er «skjermen
// kommer øverst», så to fokus rett etter hverandre kan prøves.
const mockFocus: { callback: (() => void) | null } = { callback: null };
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => {
    mockFocus.callback = callback;
  },
}));
function focus() {
  mockFocus.callback?.();
}

let release: () => void = () => undefined;
const mockMarkVisitRead = jest.fn(
  (_surface: VisitSurface, _entityId?: string) =>
    new Promise<void>((resolve) => {
      release = resolve;
    }),
);
jest.mock('../data/markRead', () => ({
  markVisitRead: (surface: VisitSurface, entityId?: string) => mockMarkVisitRead(surface, entityId),
}));

const GAME = '0f8e6c1a-2b3d-4e5f-8a9b-0c1d2e3f4a5b';

beforeEach(() => {
  jest.clearAllMocks();
  mockFocus.callback = null;
});

describe('useMarkVisitRead', () => {
  it('merker flaten for spillet når skjermen vises', async () => {
    await renderHook(() => useMarkVisitRead('gameHome', GAME));
    focus();
    expect(mockMarkVisitRead).toHaveBeenCalledTimes(1);
    expect(mockMarkVisitRead).toHaveBeenCalledWith('gameHome', GAME);
  });

  it('starter ikke et nytt kall mens ett venter, men merker igjen ved neste visning', async () => {
    await renderHook(() => useMarkVisitRead('friends'));
    focus();
    focus();
    expect(mockMarkVisitRead).toHaveBeenCalledTimes(1);

    await act(async () => {
      release();
    });
    focus();
    expect(mockMarkVisitRead).toHaveBeenCalledTimes(2);
    expect(mockMarkVisitRead).toHaveBeenLastCalledWith('friends', undefined);
  });

  // K9-5 (#3042): Kavalkaden merkes først når den er lastet, som på webben.
  it('merker ikke mens den er slått av, og merker én gang når den slås på', async () => {
    const { rerender } = await renderHook(({ enabled }: { enabled: boolean }) => useMarkVisitRead('kavalkade', undefined, enabled), {
      initialProps: { enabled: false },
    });
    focus();
    expect(mockMarkVisitRead).not.toHaveBeenCalled();

    // Skjermen har fokus; den nye callbacken kjøres slik `useFocusEffect` gjør.
    await rerender({ enabled: true });
    focus();
    expect(mockMarkVisitRead).toHaveBeenCalledTimes(1);
    expect(mockMarkVisitRead).toHaveBeenCalledWith('kavalkade', undefined);
  });
});

/** Skjermene, flaten de ber om, og id-en de sender med. */
const CALLERS: Record<string, { surface: VisitSurface; entity: string | null }> = {
  'CupParticipants.tsx': { surface: 'cupParticipants', entity: 'cupId' },
  'GameHome.tsx': { surface: 'gameHome', entity: 'gameId' },
  'Hole.tsx': { surface: 'gameHole', entity: 'gameId' },
  'Approve.tsx': { surface: 'gameApprove', entity: 'gameId' },
  'Leaderboard.tsx': { surface: 'gameLeaderboard', entity: 'gameId' },
  'Friends.tsx': { surface: 'friends', entity: null },
  // Appens lever-port, webbens /games/[id]/submit: leveringspåminnelsen.
  'Scorecard.tsx': { surface: 'gameSubmit', entity: 'gameId' },
  // #2203: appens avslutt-skjerm, webbens /games/[id]/avslutt.
  'EndGame.tsx': { surface: 'gameFinish', entity: 'gameId' },
  // Webbens /profile/historikk er én side med dagbok og statistikk (der
  // merkene står). Appen deler den i to skjermer; begge er historikken.
  'RoundDiary.tsx': { surface: 'history', entity: null },
  'RoundStats.tsx': { surface: 'history', entity: null },
  // #2638: ligasiden, webbens /liga/[id]: varslene om at en runde er åpen
  // eller stenger snart.
  'League.tsx': { surface: 'league', entity: 'leagueId' },
  'LeagueSurvey.tsx': { surface: 'leagueSurvey', entity: 'leagueId' },
  // #2661: markørens kort, webbens /liga/[id]/godkjenn/…: markørens varsel.
  'MarkerApprove.tsx': { surface: 'leagueMarker', entity: 'gameId' },
  // #3043: Kavalkaden, webbens /kavalkade/[year]: «Kavalkaden er klar».
  'Kavalkade.tsx': { surface: 'kavalkade', entity: null },
};

// #2752: cup-rommet er webbens /cup/[id] og /cup/[id]/resultater på én skjerm, og
// merker derfor begge flatene: varslene om start og avdekking, og om resultatet.
const CUP_CALLS = [
  { surface: 'cup', entity: 'cupId' },
  { surface: 'cupResults', entity: 'cupId' },
];

describe('skjermene som merker', () => {
  it('hver skjerm ber om sin egen flate, med spillets id', () => {
    const dir = path.join(__dirname, '../screens');
    const found = readdirSync(dir)
      .filter((name) => name.endsWith('.tsx') && !name.endsWith('.test.tsx'))
      .flatMap((name) =>
        [...readFileSync(path.join(dir, name), 'utf8').matchAll(
          /useMarkVisitRead\('(\w+)'(?:, (\w+))?(?:, [^)]+)?\)/g,
        )].map((m) => [name, { surface: m[1], entity: m[2] === 'undefined' ? null : (m[2] ?? null) }] as const),
      );
    const single = found.filter(([name]) => name !== 'Cup.tsx');
    expect(Object.fromEntries(single)).toEqual(CALLERS);
    expect(single).toHaveLength(Object.keys(CALLERS).length);
    expect(found.filter(([name]) => name === 'Cup.tsx').map(([, call]) => call)).toEqual(CUP_CALLS);
  });
});
