import { describe, expect, it } from 'vitest';
import { CONFIRM_RADIUS_M, CORRECT_AFTER_M, PLAYERS_TO_CORRECT, resolveCoursePosition } from './resolveCoursePosition';

/**
 * Type A (#2464 part 3, written before the rule): how players' reports
 * confirm or correct a course's place. Distances by haversine; 0.01° of
 * latitude is about 1.11 km.
 */

const STIKLESTAD = { lat: 63.8173, lng: 11.4145 };
const near = (dLat: number) => ({ lat: STIKLESTAD.lat + dLat, lng: STIKLESTAD.lng });

describe('resolveCoursePosition', () => {
  it('has the limits the contract names', () => {
    expect(CONFIRM_RADIUS_M).toBe(3000);
    expect(CORRECT_AFTER_M).toBe(5000);
    expect(PLAYERS_TO_CORRECT).toBe(2);
  });

  it('without a place, the first report becomes the place', () => {
    expect(resolveCoursePosition(null, [{ lat: 63.81234, lng: 11.41567 }])).toEqual({
      lat: 63.8123,
      lng: 11.4157,
      source: 'players',
    });
  });

  it('a report within 3 km confirms the place from the map, at the median of the near reports', () => {
    // 0.01° ≈ 1.1 km: within 3 km.
    const result = resolveCoursePosition({ ...STIKLESTAD, source: 'osm' }, [near(0.01)]);
    expect(result).toEqual({ lat: 63.8273, lng: 11.4145, source: 'players' });
  });

  it('one report more than 5 km away changes nothing', () => {
    // 0.07° ≈ 7.8 km.
    expect(resolveCoursePosition({ ...STIKLESTAD, source: 'osm' }, [near(0.07)])).toBeNull();
  });

  it('a report between 3 and 5 km away changes nothing', () => {
    // 0.035° ≈ 3.9 km.
    expect(resolveCoursePosition({ ...STIKLESTAD, source: 'osm' }, [near(0.035)])).toBeNull();
  });

  it('two reports that agree, more than 5 km away, correct the place to their median', () => {
    // Both ≈ 7.8 km away and 1.1 km from each other.
    const result = resolveCoursePosition({ ...STIKLESTAD, source: 'osm' }, [near(0.07), near(0.08)]);
    expect(result).toEqual({ lat: 63.8923, lng: 11.4145, source: 'players' });
  });

  it('two far reports that do not agree change nothing', () => {
    // 7.8 km north and 7.8 km south: 15.6 km apart.
    expect(resolveCoursePosition({ ...STIKLESTAD, source: 'osm' }, [near(0.07), near(-0.07)])).toBeNull();
  });

  it('a near report wins over far ones', () => {
    const result = resolveCoursePosition({ ...STIKLESTAD, source: 'osm' }, [near(0.07), near(0.08), near(0.001)]);
    expect(result).toEqual({ lat: 63.8183, lng: 11.4145, source: 'players' });
  });

  it('a place the players set moves to the median of the reports near it', () => {
    const result = resolveCoursePosition({ ...STIKLESTAD, source: 'players' }, [near(0), near(0.002), near(0.004)]);
    expect(result).toEqual({ lat: 63.8193, lng: 11.4145, source: 'players' });
  });

  it('a far report does not move a place the players set', () => {
    expect(resolveCoursePosition({ ...STIKLESTAD, source: 'players' }, [near(0), near(0.2)])).toEqual({
      ...STIKLESTAD,
      source: 'players',
    });
    expect(resolveCoursePosition({ ...STIKLESTAD, source: 'players' }, [near(0.2)])).toBeNull();
  });

  it('without reports nothing changes', () => {
    expect(resolveCoursePosition({ ...STIKLESTAD, source: 'osm' }, [])).toBeNull();
    expect(resolveCoursePosition(null, [])).toBeNull();
  });
});
