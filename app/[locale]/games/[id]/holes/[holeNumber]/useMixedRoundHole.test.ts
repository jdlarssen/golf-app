import { renderHook } from '@testing-library/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMixedRoundConfig } from '@/lib/games/mixedRound';
import { useMixedRoundHole, type MixedRoundHoleProps } from './useMixedRoundHole';

// #3209: strokes entered on this phone count before they are synced.
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: vi.fn() }));

const T1 = '2026-12-26T10:00:00.000Z';
const T2 = '2026-12-26T11:00:00.000Z';
const IDS = ['selma', 'aksel', 'tuva', 'even'];
const row = (userId: string, holeNumber: number, strokes: number | null, clientUpdatedAt = T1) => ({
  userId,
  holeNumber,
  strokes,
  clientUpdatedAt,
});
/** Hole 1–9: Selma and Aksel against Tuva and Even. Hole 10–18: a level hole moves its point to the next. */
const known = (strokes: ReturnType<typeof row>[]): MixedRoundHoleProps => ({
  setup: 'known',
  config: buildMixedRoundConfig({
    parts: [
      { from: 1, to: 9, game: 'best_ball', pairing: '12-34', per: 'hole', points: 1 },
      { from: 10, to: 18, game: 'all', per: 'hole', tie: 'carry', points: 1 },
    ],
  }),
  players: IDS.map((userId, i) => ({ userId, teamNumber: i + 1, flightNumber: 1, courseHandicap: 0 })),
  withdrawnUserIds: [],
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
  strokes,
  names: { selma: 'Selma', aksel: 'Aksel', tuva: 'Tuva', even: 'Even' },
});
const allFours = IDS.map((id) => row(id, 10, 4));
const hole = (mixedRound: MixedRoundHoleProps | null, currentHole: number, standingsHidden = false) =>
  renderHook(() =>
    useMixedRoundHole({ mixedRound, gameId: 'g1', myUserId: 'selma', currentHole, standingsHidden }),
  ).result.current;

/** The line about the points after a level hole 10, with plain spaces. */
const points = (currentHole: number, hidden = false) =>
  hole(known(allFours), currentHole, hidden)?.line?.sub?.replace(/\s/g, ' ');

beforeEach(() => {
  vi.mocked(useLiveQuery).mockReturnValue([]);
});

describe('useMixedRoundHole', () => {
  it('says who you play with, against whom, and what the hole gives', () => {
    const result = hole(known([]), 1);
    expect(result?.line?.title).toBe('Du spiller med Aksel');
    expect(result?.line?.sub).toContain('Best ball mot Tuva og Even');
    expect(result?.seatLine('aksel')).toBe('På laget ditt');
    expect(result?.locked).toBe(false);
  });

  it('moves the point of a level hole, and the newest stroke wins without a net', () => {
    expect(points(11)).toContain('2 poeng, 1 fra hull 10');
    // Entered on this phone after the server's row: hole 10 is no longer level.
    vi.mocked(useLiveQuery).mockReturnValue([row('selma', 10, 3, T2)]);
    expect(points(11)).toMatch(/· 1 poeng$/);
  });

  it('keeps a moved point to itself while the standings are hidden', () => {
    expect(points(11, true)).toMatch(/· 1 poeng$/);
  });

  it('closes the entry when the setup is unknown, and stays out of other formats', () => {
    expect(hole({ setup: 'unknown' }, 3)).toMatchObject({
      line: { title: 'Nettsiden kjenner ikke dette oppsettet ennå', sub: null, side: null },
      hint: null,
      locked: true,
    });
    expect(hole(null, 3)).toBeNull();
  });
});
