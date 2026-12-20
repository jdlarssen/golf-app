import 'server-only';
import { tornyUserAgent } from '@/lib/http/tornyUserAgent';
import type { WeatherStep } from './forecastAt';

/**
 * MET's forecast for a place (#2464): Locationforecast 2.0 «compact».
 *
 * MET's terms (api.met.no/doc/TermsOfService, read 20.12): our own
 * User-Agent with the domain, at most 4 decimals in the coordinates, and no
 * new call for the same place before `Expires`. The answer is kept in Next's
 * fetch cache for an hour, shared by every caller and keyed on the rounded
 * coordinates (never on a user or a round). MET's `Expires` stood 30–31
 * minutes ahead in the answers read 20.12, so an hour never asks before it.
 * Only a 200 is kept (node_modules/next/dist/docs/01-app/03-api-reference/
 * 04-functions/fetch.md).
 *
 * Every failure is `null` and one `console.warn`, never a thrown error: no
 * weather only means no weather line.
 */

export const LOCATIONFORECAST_URL = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
export const FORECAST_CACHE_SECONDS = 3600;
const TIMEOUT_MS = 3000;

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

export async function locationforecast(
  lat: number,
  lng: number,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<WeatherStep[] | null> {
  const url = `${LOCATIONFORECAST_URL}?lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}`;
  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': tornyUserAgent(), Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'force-cache',
      next: { revalidate: FORECAST_CACHE_SECONDS },
    });
    if (!res.ok) {
      console.warn(`[locationforecast] MET answered ${res.status}`);
      return null;
    }
    const steps = toWeatherSteps(await res.json());
    if (!steps) console.warn('[locationforecast] MET answer has no timeseries');
    return steps;
  } catch (error) {
    console.warn('[locationforecast] MET failed', error instanceof Error ? error.message : error);
    return null;
  }
}
