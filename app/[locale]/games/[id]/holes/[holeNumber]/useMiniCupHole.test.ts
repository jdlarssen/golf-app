import { renderHook } from '@testing-library/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMiniCupConfig } from '@/lib/games/miniCup';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import { latestStrokes, useMiniCupHole, type MiniCupHoleProps, type MiniCupStrokeRow } from './useMiniCupHole';

// #3199: strokes entered on this phone count before they are synced.
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: vi.fn() }));

const T1 = '2026-12-26T10:00:00.000Z';
const T2 = '2026-12-26T11:00:00.000Z';
const row = (userId: string, holeNumber: number, strokes: number | null, clientUpdatedAt: string | null = T1) => ({
  userId,
  holeNumber,
  strokes,
  clientUpdatedAt,
});
const IDS = ['selma', 'aksel', 'tuva', 'even'];
/** Selma and Tuva win every hole. */
const strokesTo = (last: number, from = 1): MiniCupStrokeRow[] =>
  IDS.flatMap((id) =>
    Array.from({ length: last - from + 1 }, (_, i) => row(id, from + i, id === 'selma' || id === 'tuva' ? 4 : 5)),
  );

const known = (strokes: MiniCupStrokeRow[]): MiniCupHoleProps => ({
  setup: 'known',
  config: stampNewGameModeConfig(buildMiniCupConfig()),
  players: IDS.map((userId, i) => ({
    userId,
    teamNumber: i + 1,
    flightNumber: 1,
    courseHandicap: userId === 'tuva' ? 18 : 10,
  })),
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
  strokes,
  names: { selma: 'Selma', aksel: 'Aksel', tuva: 'Tuva', even: 'Even' },
});

const hole = (miniCup: MiniCupHoleProps | null, currentHole: number) =>
  renderHook(() => useMiniCupHole({ miniCup, gameId: 'g1', myUserId: 'selma', currentHole })).result.current;

beforeEach(() => {
  vi.mocked(useLiveQuery).mockReturnValue([]);
});

describe('latestStrokes', () => {
  it('keeps the stroke entered last, whichever side it comes from', () => {
    expect(latestStrokes([row('a', 1, 4, T2), row('a', 1, 6, T1)])).toEqual([row('a', 1, 4, T2)]);
    expect(latestStrokes([row('a', 1, 4, T1), row('a', 1, null, T2)])).toEqual([row('a', 1, null, T2)]);
    expect(latestStrokes([row('a', 1, 4, null), row('a', 1, 5, T1)])).toEqual([row('a', 1, 5, T1)]);
  });
});

describe('useMiniCupHole', () => {
  it('waits on hole 10 while hole 1–9 is missing, and gives nobody strokes', () => {
    const cup = hole(known(strokesTo(1)), 10);
    expect(cup?.line?.title).toBe('Finalene venter');
    expect(cup?.strokes('tuva')).toBeNull();
  });

  it('sets up the final from strokes only this phone has', () => {
    vi.mocked(useLiveQuery).mockReturnValue(strokesTo(9, 2));
    const cup = hole(known(strokesTo(1)), 10);
    expect(cup?.line?.title).toBe('Finale mot Tuva');
    expect(cup?.seatLine('tuva')).toBe('Møter deg');
    expect(hole(known(strokesTo(9)), 1)?.strokes('tuva')).toBe(1);
  });

  it('says so when the setup is unknown, and stays out of other formats', () => {
    const title = 'Nettsiden kjenner ikke dette oppsettet ennå';
    expect(hole({ setup: 'unknown', canEnterStrokes: true }, 3)?.line).toEqual({
      title,
      sub: 'Du kan fortsatt føre slag.',
      side: null,
    });
    expect(hole({ setup: 'unknown', canEnterStrokes: false }, 3)?.line).toEqual({ title, sub: null, side: null });
    expect(hole(null, 3)).toBeNull();
  });
});
