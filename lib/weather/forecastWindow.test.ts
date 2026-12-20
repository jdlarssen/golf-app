import { describe, expect, it } from 'vitest';
import {
  forecastWindow,
  symbolRank,
  tempRangeText,
  toWeatherSteps,
  windowClock,
  type WeatherStep,
} from './forecastWindow';
import metAnswer from './__fixtures__/met-compact-stiklestad-2026-12-20.json';

/**
 * Type A (#2464, the owner's rule of 20.12): the weather line covers tee-off
 * to 6 hours after. Every expected value below is worked out by hand from the
 * steps written next to it.
 */

const step = (time: string, periodHours: 1 | 6, tempC: number, precipMm: number, symbolCode = 'cloudy'): WeatherStep => ({
  time,
  periodHours,
  tempC,
  precipMm,
  symbolCode,
});

/** Hourly steps from `fromHour` UTC on 21.12, `count` of them, temp = hour / 2, 0,1 mm each. */
function hourly(fromHour: number, count: number, symbol: (h: number) => string = (h) => (h === 13 ? 'lightrain' : 'cloudy')): WeatherStep[] {
  return Array.from({ length: count }, (_, i) => {
    const h = fromHour + i;
    const day = 21 + Math.floor(h / 24);
    const time = `2026-12-${day}T${String(h % 24).padStart(2, '0')}:00:00Z`;
    return step(time, 1, h / 2, 0.1, symbol(h));
  });
}

describe('forecastWindow', () => {
  it('hourly steps only: the six hours from tee-off', () => {
    // Steps 08..17 UTC. Tee-off 10:00 → window 10–16: the steps at 10, 11, 12, 13, 14, 15.
    // Temps 5,0 … 7,5 → 5–8 (7,5 rounds to 8). Rain 6 × 0,1 = 0,6. Worst: lightrain at 13.
    expect(forecastWindow(hourly(8, 10), '2026-12-21T10:00:00Z')).toEqual({
      symbolCode: 'lightrain',
      tempMinC: 5,
      tempMaxC: 8,
      precipMm: 0.6,
      fromIso: '2026-12-21T10:00:00.000Z',
      toIso: '2026-12-21T16:00:00.000Z',
    });
  });

  it('a tee-off between whole hours counts both edge steps in full', () => {
    // Tee-off 10:30 → window 10:30–16:30 overlaps the steps 10 … 16: 7 × 0,1 = 0,7. Temps 5,0 … 8,0.
    expect(forecastWindow(hourly(8, 10), '2026-12-21T10:30:00Z')).toMatchObject({ tempMinC: 5, tempMaxC: 8, precipMm: 0.7 });
  });

  it('6-hour steps only: the rain of the step that covers most of the window', () => {
    // 06–12 (2,0 mm, 3°), 12–18 (4,4 mm, 6°), 18–24 (9 mm). Tee-off 10 → window 10–16:
    // 06–12 overlaps 2 h, 12–18 overlaps 4 h → rain 4,4. Temps 3 and 6 → 3–6. 18–24 is outside.
    const steps = [
      step('2026-12-24T06:00:00Z', 6, 3, 2.0, 'cloudy'),
      step('2026-12-24T12:00:00Z', 6, 6, 4.4, 'rain'),
      step('2026-12-24T18:00:00Z', 6, 1, 9, 'heavysnow'),
    ];
    expect(forecastWindow(steps, '2026-12-24T10:00:00Z')).toEqual({
      symbolCode: 'rain',
      tempMinC: 3,
      tempMaxC: 6,
      precipMm: 4.4,
      fromIso: '2026-12-24T10:00:00.000Z',
      toIso: '2026-12-24T16:00:00.000Z',
    });
  });

  it('a mix: hourly steps in full, plus the widest 6-hour step', () => {
    // Hourly 12..17 (0,1 mm each), then 6-hour 18–24 (1,5 mm, 2°) and 00–06 (3 mm).
    // Tee-off 15 → window 15–21: hourly 15, 16, 17 = 0,3; 18–24 overlaps 3 h → +1,5 = 1,8.
    // Temps 7,5 / 8,0 / 8,5 and 2 → 2–9 (8,5 rounds to 9).
    const steps = [
      ...hourly(12, 6),
      step('2026-12-21T18:00:00Z', 6, 2, 1.5, 'sleet'),
      step('2026-12-22T00:00:00Z', 6, 0, 3, 'snow'),
    ];
    expect(forecastWindow(steps, '2026-12-21T15:00:00Z')).toMatchObject({
      symbolCode: 'sleet',
      tempMinC: 2,
      tempMaxC: 9,
      precipMm: 1.8,
      toIso: '2026-12-21T21:00:00.000Z',
    });
  });

  it('ends where the forecast ends, and is null when nothing overlaps', () => {
    // Steps 08..11 end at 12:00. Tee-off 10 → 10–12, steps 10 and 11: 0,2 mm, temps 5,0 and 5,5 → 5–6.
    const steps = hourly(8, 4);
    expect(forecastWindow(steps, '2026-12-21T10:00:00Z')).toMatchObject({
      precipMm: 0.2,
      tempMinC: 5,
      tempMaxC: 6,
      toIso: '2026-12-21T12:00:00.000Z',
    });
    expect(forecastWindow(steps, '2026-12-21T12:00:00Z')).toBeNull();
  });

  it('runs over midnight', () => {
    // Steps 20Z (21.12) … 04Z (22.12). Tee-off 21Z → window 21Z–03Z: steps 21, 22, 23, 00, 01, 02.
    const steps = hourly(20, 9, () => 'fair_night');
    const weather = forecastWindow(steps, '2026-12-21T21:00:00Z');
    expect(weather).toMatchObject({ precipMm: 0.6, toIso: '2026-12-22T03:00:00.000Z' });
    // On Oslo's clock: 22–4.
    expect(windowClock(weather!.fromIso, 'Europe/Oslo', '.')).toBe('22');
    expect(windowClock(weather!.toIso, 'Europe/Oslo', '.')).toBe('4');
  });

  it('starts where the forecast starts when tee-off is earlier', () => {
    // Steps from 08Z; tee-off 07:15 → window 07:15–13:15, but the data starts at 08:00.
    expect(forecastWindow(hourly(8, 10), '2026-12-21T07:15:00Z')).toMatchObject({
      fromIso: '2026-12-21T08:00:00.000Z',
      toIso: '2026-12-21T13:15:00.000Z',
    });
  });

  it('takes the earlier 6-hour step when two cover the window equally', () => {
    // 06–12 (1 mm) and 12–18 (5 mm); tee-off 09 → window 09–15: 3 h each → the first, 1 mm.
    const steps = [step('2026-12-24T06:00:00Z', 6, 3, 1), step('2026-12-24T12:00:00Z', 6, 4, 5)];
    expect(forecastWindow(steps, '2026-12-24T09:00:00Z')?.precipMm).toBe(1);
  });

  it('is null more than 1 hour before the first step, without steps, or without a time', () => {
    const steps = hourly(8, 10);
    expect(forecastWindow(steps, '2026-12-21T07:15:00Z')).not.toBeNull();
    expect(forecastWindow(steps, '2026-12-21T06:59:00Z')).toBeNull();
    expect(forecastWindow([], '2026-12-21T10:00:00Z')).toBeNull();
    expect(forecastWindow(null, '2026-12-21T10:00:00Z')).toBeNull();
    expect(forecastWindow(steps, null)).toBeNull();
    expect(forecastWindow(steps, 'not a time')).toBeNull();
  });

  it('never shows minus zero', () => {
    const steps = [step('2026-12-21T09:00:00Z', 1, -0.4, 0)];
    expect(forecastWindow(steps, '2026-12-21T09:00:00Z')).toMatchObject({ tempMinC: 0, tempMaxC: 0 });
  });

  it('on the real MET answer for Stiklestad (20.12)', () => {
    const steps = toWeatherSteps(metAnswer) as WeatherStep[];
    // Monday 21.12, tee-off 09:20Z: the window reaches 15:20Z, inside the hourly steps.
    const weather = forecastWindow(steps, '2026-12-21T09:20:00Z');
    expect(weather).not.toBeNull();
    expect(weather!.toIso).toBe('2026-12-21T15:20:00.000Z');
    expect(weather!.tempMinC).toBeLessThanOrEqual(weather!.tempMaxC);
    // The last step (30.12 06:00, 6 h) ends at 12:00: a tee-off at 11:00 gets one hour, at 12:00 none.
    expect(forecastWindow(steps, '2026-12-30T11:00:00Z')?.toIso).toBe('2026-12-30T12:00:00.000Z');
    expect(forecastWindow(steps, '2026-12-30T12:00:00Z')).toBeNull();
  });
});

describe('symbolRank', () => {
  it('ranks thunder > snow/sleet > rain > showers > cloudy > partly cloudy > clear', () => {
    const order = ['rainandthunder', 'snow', 'rain', 'rainshowers_day', 'cloudy', 'partlycloudy_day', 'clearsky_day'];
    const ranks = order.map(symbolRank);
    expect([...ranks].sort((a, b) => b - a)).toEqual(ranks);
    expect(new Set(ranks).size).toBe(order.length);
  });

  it('ranks heavy over plain over light within a family, and sleet with snow', () => {
    expect(symbolRank('heavyrain')).toBeGreaterThan(symbolRank('rain'));
    expect(symbolRank('rain')).toBeGreaterThan(symbolRank('lightrain'));
    expect(Math.floor(symbolRank('sleet') / 10)).toBe(Math.floor(symbolRank('snow') / 10));
    expect(symbolRank('lightrain')).toBeGreaterThan(symbolRank('heavyrainshowers_day'));
  });
});

describe('the line’s numbers', () => {
  it('writes one temperature when low and high are equal', () => {
    expect(tempRangeText({ tempMinC: 4, tempMaxC: 7 })).toBe('4–7');
    expect(tempRangeText({ tempMinC: 4, tempMaxC: 4 })).toBe('4');
  });

  it('writes a real minus sign, and «til» when the range goes below zero', () => {
    expect(tempRangeText({ tempMinC: -3, tempMaxC: -1 })).toBe('\u22123 til \u22121');
    expect(tempRangeText({ tempMinC: -2, tempMaxC: 3 })).toBe('\u22122 til 3');
    expect(tempRangeText({ tempMinC: -2, tempMaxC: 3 }, 'to')).toBe('\u22122 to 3');
    expect(tempRangeText({ tempMinC: -4, tempMaxC: -4 })).toBe('\u22124');
  });

  it('writes the clock without a leading zero, and minutes only when there are some', () => {
    expect(windowClock('2026-12-21T08:00:00Z', 'Europe/Oslo', '.')).toBe('9');
    expect(windowClock('2026-12-21T09:30:00Z', 'Europe/Oslo', '.')).toBe('10.30');
    expect(windowClock('2026-12-21T09:30:00Z', 'Europe/Oslo', ':')).toBe('10:30');
  });
});

describe('toWeatherSteps on the real answer', () => {
  const steps = toWeatherSteps(metAnswer) as WeatherStep[];
  it('keeps every step with a symbol and drops the last one, which has none', () => {
    expect(steps.length).toBe(metAnswer.properties.timeseries.length - 1);
    expect(steps.at(-1)).toMatchObject({ time: '2026-12-30T06:00:00Z', periodHours: 6 });
  });
  it('reads the period length off the data', () => {
    expect(steps.find((s) => s.time === '2026-12-22T17:00:00Z')?.periodHours).toBe(1);
    expect(steps.find((s) => s.time === '2026-12-22T18:00:00Z')?.periodHours).toBe(6);
  });
  it('gives null for an answer without timeseries', () => {
    expect(toWeatherSteps({ type: 'Feature' })).toBeNull();
    expect(toWeatherSteps(null)).toBeNull();
  });
});
