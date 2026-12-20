import { describe, expect, it } from 'vitest';
import { forecastAt, type WeatherStep } from './forecastAt';
import { toWeatherSteps } from './locationforecast';
import metAnswer from './__fixtures__/met-compact-stiklestad-2026-12-20.json';

/**
 * A real MET answer for Stiklestad, read 20.12 at 13:xx UTC: hourly steps
 * from 20.12 13:00 to 22.12 17:00, 6-hour steps from 22.12 18:00 to
 * 30.12 06:00, and a last step without a period.
 */
const STEPS = toWeatherSteps(metAnswer) as WeatherStep[];

describe('toWeatherSteps on the real answer', () => {
  it('keeps every step with a symbol and drops the last one, which has none', () => {
    expect(STEPS.length).toBe(metAnswer.properties.timeseries.length - 1);
    expect(STEPS.at(-1)).toMatchObject({ time: '2026-12-30T06:00:00Z', periodHours: 6 });
  });

  it('reads the period length off the data', () => {
    expect(STEPS.find((s) => s.time === '2026-12-22T17:00:00Z')?.periodHours).toBe(1);
    expect(STEPS.find((s) => s.time === '2026-12-22T18:00:00Z')?.periodHours).toBe(6);
  });

  it('gives null for an answer without timeseries', () => {
    expect(toWeatherSteps({ type: 'Feature' })).toBeNull();
    expect(toWeatherSteps(null)).toBeNull();
  });
});

describe('forecastAt', () => {
  it('picks the hourly step that covers tee-off', () => {
    expect(forecastAt(STEPS, '2026-12-21T09:20:00Z')).toEqual({
      symbolCode: 'lightrain',
      tempC: 3,
      precipMm: 0.2,
      periodHours: 1,
    });
  });

  it('marks a 6-hour step, and picks the period tee-off falls in', () => {
    expect(forecastAt(STEPS, '2026-12-24T10:00:00Z')).toEqual({
      symbolCode: 'cloudy',
      tempC: 2,
      precipMm: 0,
      periodHours: 6,
    });
  });

  it('gives null after the last step’s period, and inside it still a forecast', () => {
    expect(forecastAt(STEPS, '2026-12-30T11:59:00Z')).not.toBeNull();
    expect(forecastAt(STEPS, '2026-12-30T12:00:00Z')).toBeNull();
    expect(forecastAt(STEPS, '2027-01-03T10:00:00Z')).toBeNull();
  });

  it('takes the first step up to 1 hour before it, and nothing earlier', () => {
    expect(forecastAt(STEPS, '2026-12-20T12:15:00Z')?.symbolCode).toBe('fair_night');
    expect(forecastAt(STEPS, '2026-12-20T11:59:00Z')).toBeNull();
  });

  it('gives null without steps or without a time', () => {
    expect(forecastAt([], '2026-12-21T09:00:00Z')).toBeNull();
    expect(forecastAt(null, '2026-12-21T09:00:00Z')).toBeNull();
    expect(forecastAt(STEPS, null)).toBeNull();
    expect(forecastAt(STEPS, 'not a time')).toBeNull();
  });

  it('rounds the temperature to whole degrees and never shows minus zero', () => {
    const steps: WeatherStep[] = [{ time: '2026-12-21T09:00:00Z', symbolCode: 'cloudy', tempC: -0.4, precipMm: 2.44, periodHours: 6 }];
    expect(forecastAt(steps, '2026-12-21T10:00:00Z')).toEqual({ symbolCode: 'cloudy', tempC: 0, precipMm: 2.4, periodHours: 6 });
  });
});
