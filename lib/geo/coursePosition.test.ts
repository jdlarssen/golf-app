import { describe, expect, it, vi } from 'vitest';
import { coursePosition, type CoursePositionDeps } from './coursePosition';
import type { GeocodedCourse } from './geocodeCourse';

type Row = { name: string; lat: number | null; lng: number | null; position_checked_at: string | null; position_source?: string | null };
type Pin = { hole_number: number; lat: number; lng: number };

/**
 * A stand-in for the service-role client: one course row and its pins, with
 * the three chains coursePosition uses. `racer` writes first when given, as
 * another call that came in between.
 */
function fakeAdmin(row: Row, pins: Pin[] = [], racer?: Partial<Row>) {
  const updates: Array<Record<string, unknown>> = [];
  const client = {
    from(table: string) {
      if (table === 'green_pins') {
        return { select: () => ({ eq: async () => ({ data: pins, error: null }) }) };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...row }, error: null }) }) }),
        update: (patch: Record<string, unknown>) => ({
          eq: () => ({
            is: () => ({
              select: async () => {
                if (racer) Object.assign(row, racer);
                if (row.position_checked_at !== null) return { data: [], error: null };
                updates.push(patch);
                Object.assign(row, patch);
                return { data: [{ ...row }], error: null };
              },
            }),
          }),
        }),
      };
    },
  };
  return { client, updates, row };
}

function deps(admin: ReturnType<typeof fakeAdmin>, found: GeocodedCourse | null = null) {
  const geocode = vi.fn(async () => found);
  return { deps: { admin: () => admin.client, geocode } as unknown as CoursePositionDeps, geocode };
}

const STIKLESTAD: GeocodedCourse = { lat: 63.8173, lng: 11.4145, placeName: 'Stiklestad Golfklubb', source: 'list' };

describe('coursePosition', () => {
  it('uses the course’s own place without a lookup', async () => {
    const admin = fakeAdmin({ name: 'X', lat: 59.9, lng: 10.7, position_checked_at: '2026-12-20T10:00:00Z' });
    const { deps: d, geocode } = deps(admin);
    expect(await coursePosition('c1', d)).toEqual({ lat: 59.9, lng: 10.7 });
    expect(geocode).not.toHaveBeenCalled();
  });

  it('looks a new course up once and keeps the place on it', async () => {
    const admin = fakeAdmin({ name: 'Stiklestad Golfklubb', lat: null, lng: null, position_checked_at: null });
    const { deps: d, geocode } = deps(admin, STIKLESTAD);
    expect(await coursePosition('c1', d)).toEqual({ lat: 63.8173, lng: 11.4145 });
    expect(admin.updates).toEqual([
      expect.objectContaining({ lat: 63.8173, lng: 11.4145, position_source: 'osm', position_checked_at: expect.any(String) }),
    ]);

    // The second call reads the kept place and looks nothing up.
    expect(await coursePosition('c1', d)).toEqual({ lat: 63.8173, lng: 11.4145 });
    expect(geocode).toHaveBeenCalledTimes(1);
  });

  it('marks a miss as checked, so the name is not looked up again', async () => {
    const admin = fakeAdmin({ name: 'Testbane uten sted 2464', lat: null, lng: null, position_checked_at: null });
    const { deps: d, geocode } = deps(admin, null);
    expect(await coursePosition('c1', d)).toBeNull();
    expect(admin.updates).toEqual([{ position_checked_at: expect.any(String) }]);
    expect(await coursePosition('c1', d)).toBeNull();
    expect(geocode).toHaveBeenCalledTimes(1);
  });

  it('reads the row again when another call wrote first (0 rows is not an error here)', async () => {
    const admin = fakeAdmin(
      { name: 'Stiklestad Golfklubb', lat: null, lng: null, position_checked_at: null },
      [],
      { lat: 63.8, lng: 11.4, position_checked_at: '2026-12-20T10:00:00Z' },
    );
    const { deps: d } = deps(admin, STIKLESTAD);
    expect(await coursePosition('c1', d)).toEqual({ lat: 63.8, lng: 11.4 });
    expect(admin.updates).toEqual([]);
  });

  it('falls back on the median of the holes’ green centres, rounded to 4 decimals', async () => {
    const admin = fakeAdmin({ name: 'X', lat: null, lng: null, position_checked_at: '2026-12-20T10:00:00Z' }, [
      { hole_number: 1, lat: 60.000011, lng: 10.000011 },
      { hole_number: 1, lat: 60.000031, lng: 10.000031 },
      { hole_number: 2, lat: 60.01, lng: 10.01 },
      { hole_number: 3, lat: 61, lng: 11 },
    ]);
    const { deps: d } = deps(admin);
    expect(await coursePosition('c1', d)).toEqual({ lat: 60.01, lng: 10.01 });
  });

  it('gives null without a place and without greens', async () => {
    const admin = fakeAdmin({ name: 'X', lat: null, lng: null, position_checked_at: '2026-12-20T10:00:00Z' });
    const { deps: d } = deps(admin);
    expect(await coursePosition('c1', d)).toBeNull();
  });
});
