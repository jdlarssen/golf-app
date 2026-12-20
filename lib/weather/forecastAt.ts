/**
 * The weather at tee-off (#2464) — pure TS, no imports (Type A). Shared by
 * the web's «Hvor og når?» and the app's «Nytt spill»: the server sends the
 * whole forecast for the course once, and changing the time picks a step here
 * without a new call. `toWeatherSteps` turns MET's answer into the steps; it
 * lives here, not in the server's fetch, so the app's tests read the same
 * stored answer (lib/weather/__fixtures__).
 */

/** One step of MET's forecast, as the server sends it (lib/weather/locationforecast.ts). */
export type WeatherStep = {
  /** Start of the period, ISO in UTC. */
  time: string;
  /** MET's symbol code, e.g. `lightrain` or `partlycloudy_day`. */
  symbolCode: string;
  /** Air temperature at `time`, °C. */
  tempC: number;
  /** Precipitation over the period, mm. */
  precipMm: number;
  /** 1 near in time, 6 further out. Read off the data, never assumed. */
  periodHours: 1 | 6;
};

export type TeeOffWeather = {
  symbolCode: string;
  /** Whole degrees. */
  tempC: number;
  /** One decimal. */
  precipMm: number;
  periodHours: 1 | 6;
};

type Period = { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } };
type Timestep = {
  time?: string;
  data?: {
    instant?: { details?: { air_temperature?: number } };
    next_1_hours?: Period;
    next_6_hours?: Period;
  };
};

/** One step per period with a symbol: the 1-hour period where MET gives one, else the 6-hour one. */
export function toWeatherSteps(body: unknown): WeatherStep[] | null {
  const timeseries = (body as { properties?: { timeseries?: unknown } } | null)?.properties?.timeseries;
  if (!Array.isArray(timeseries)) return null;
  const steps: WeatherStep[] = [];
  for (const raw of timeseries as Timestep[]) {
    const tempC = raw.data?.instant?.details?.air_temperature;
    const one = raw.data?.next_1_hours;
    const six = raw.data?.next_6_hours;
    const period = one?.summary?.symbol_code ? one : six?.summary?.symbol_code ? six : null;
    if (!raw.time || typeof tempC !== 'number' || !period?.summary?.symbol_code) continue;
    steps.push({
      time: raw.time,
      symbolCode: period.summary.symbol_code,
      tempC,
      precipMm: period.details?.precipitation_amount ?? 0,
      periodHours: period === one ? 1 : 6,
    });
  }
  return steps;
}

const HOUR_MS = 3_600_000;

/**
 * The step that covers tee-off, else the step that starts nearest to it.
 * `null` when tee-off is after the last step's period, more than 1 hour
 * before the first step, or not a time at all.
 */
export function forecastAt(steps: readonly WeatherStep[] | null | undefined, teeOffIso: string | null | undefined): TeeOffWeather | null {
  if (!steps?.length || !teeOffIso) return null;
  const at = Date.parse(teeOffIso);
  if (!Number.isFinite(at)) return null;

  const first = Date.parse(steps[0].time);
  const last = steps[steps.length - 1];
  const end = Date.parse(last.time) + last.periodHours * HOUR_MS;
  if (at < first - HOUR_MS || at >= end) return null;

  let pick: WeatherStep | null = null;
  let nearest = Infinity;
  for (const step of steps) {
    const start = Date.parse(step.time);
    if (at >= start && at < start + step.periodHours * HOUR_MS) {
      pick = step;
      break;
    }
    const distance = Math.abs(start - at);
    if (distance < nearest) {
      nearest = distance;
      pick = step;
    }
  }
  if (!pick) return null;
  return {
    symbolCode: pick.symbolCode,
    tempC: Math.round(pick.tempC) || 0,
    precipMm: Math.round(pick.precipMm * 10) / 10,
    periodHours: pick.periodHours,
  };
}
