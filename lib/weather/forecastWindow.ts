/**
 * The weather for the round (#2464) — pure TS, no imports (Type A). Shared by
 * the web's «Hvor og når?» and the app's «Nytt spill»: the server sends the
 * whole forecast for the course once, and changing the time picks the window
 * here without a new call.
 *
 * The owner's rule (20.12, addendum on #2464): the line covers the whole
 * round, from tee-off to 6 hours after. `toWeatherSteps` turns MET's answer
 * into steps; it lives here, not in the server's fetch, so the app's tests
 * read the same stored answer (lib/weather/__fixtures__).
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

/** The weather line for one round. */
export type RoundWeather = {
  /** The worst symbol in the window (`symbolRank`). */
  symbolCode: string;
  /** Whole degrees; equal when the window has one temperature. */
  tempMinC: number;
  tempMaxC: number;
  /** One decimal. */
  precipMm: number;
  /** Tee-off, or where the forecast starts when that is later. ISO in UTC. */
  fromIso: string;
  /** Tee-off + 6 h, or where the forecast ends when it ends sooner. */
  toIso: string;
};

/** How long a round is, for the weather (the owner: «6 timer fra tee-off»). */
export const ROUND_WINDOW_HOURS = 6;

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

/**
 * How bad a MET symbol is, for «the worst in the window»: thunder > snow or
 * sleet > rain > showers > cloudy or fog > partly cloudy > fair or clear.
 * Within a family, heavy > plain > light. The one home of the ranking.
 */
export function symbolRank(symbolCode: string): number {
  const base = symbolCode.replace(/_(day|night|polartwilight)$/, '');
  const intensity = base.startsWith('heavy') ? 2 : base.startsWith('light') ? 0 : 1;
  let family: number;
  if (base.includes('thunder')) family = 7;
  else if (base.includes('snow') || base.includes('sleet')) family = 6;
  else if (base.includes('rain') && !base.includes('showers')) family = 5;
  else if (base.includes('showers')) family = 4;
  else if (base === 'cloudy' || base === 'fog') family = 3;
  else if (base === 'partlycloudy') family = 2;
  else family = 1;
  return family * 10 + intensity;
}

const HOUR_MS = 3_600_000;

const wholeDegrees = (c: number) => Math.round(c) || 0;

/**
 * The weather from tee-off to 6 hours after, from every step that overlaps
 * that window:
 * - temperature: lowest and highest of those steps, whole degrees;
 * - rain: every overlapping hourly step counts in full; of the 6-hour steps
 *   only the one that covers most of the window counts (no split millimetres
 *   that look sharper than the forecast is);
 * - symbol: the worst one (`symbolRank`).
 * The window ends where the forecast ends, when that is sooner. `null` when
 * tee-off is not a time, no step overlaps, or tee-off is more than 1 hour
 * before the first step.
 */
export function forecastWindow(
  steps: readonly WeatherStep[] | null | undefined,
  teeOffIso: string | null | undefined,
  hours: number = ROUND_WINDOW_HOURS,
): RoundWeather | null {
  if (!steps?.length || !teeOffIso) return null;
  const from = Date.parse(teeOffIso);
  if (!Number.isFinite(from)) return null;
  if (from < Date.parse(steps[0].time) - HOUR_MS) return null;
  const to = from + hours * HOUR_MS;

  const inWindow = steps
    .map((step) => {
      const start = Date.parse(step.time);
      const end = start + step.periodHours * HOUR_MS;
      return { step, start, end, overlap: Math.min(end, to) - Math.max(start, from) };
    })
    .filter((s) => s.overlap > 0);
  if (inWindow.length === 0) return null;

  const hourly = inWindow.filter((s) => s.step.periodHours === 1);
  const sixHour = inWindow.filter((s) => s.step.periodHours === 6);
  const widest = sixHour.reduce<(typeof sixHour)[number] | null>(
    (best, s) => (best === null || s.overlap > best.overlap ? s : best),
    null,
  );
  const precip = hourly.reduce((sum, s) => sum + s.step.precipMm, 0) + (widest?.step.precipMm ?? 0);

  const temps = inWindow.map((s) => s.step.tempC);
  const worst = inWindow.reduce((a, b) => (symbolRank(b.step.symbolCode) > symbolRank(a.step.symbolCode) ? b : a));
  const coveredTo = Math.min(to, Math.max(...inWindow.map((s) => s.end)));
  // A tee-off up to an hour before the first step: the line starts where the data does.
  const coveredFrom = Math.max(from, Math.min(...inWindow.map((s) => s.start)));

  return {
    symbolCode: worst.step.symbolCode,
    tempMinC: wholeDegrees(Math.min(...temps)),
    tempMaxC: wholeDegrees(Math.max(...temps)),
    precipMm: Math.round(precip * 10) / 10,
    fromIso: new Date(coveredFrom).toISOString(),
    toIso: new Date(coveredTo).toISOString(),
  };
}

/**
 * «9», «10» or «10.30» on the round's clock (`separator` «.» in Norwegian, «:» in
 * English), for the line's «kl. 10–16». `Intl` with `timeZone` works in
 * Hermes too.
 */
export function windowClock(iso: string, zone: string, separator: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const h = String(Number(hour));
  return minute === '00' ? h : `${h}${separator}${minute}`;
}

/** A degree with a real minus sign (U+2212), so «−3» does not read as a dash. */
const degrees = (c: number) => (c < 0 ? `\u2212${-c}` : String(c));

/**
 * «4–7», «4» when the window has one temperature, and «−3 til 1» when it
 * goes below zero: an en dash next to a minus sign reads as «−3–−1».
 * `until` is the word between («til», «to»).
 */
export function tempRangeText(weather: Pick<RoundWeather, 'tempMinC' | 'tempMaxC'>, until = 'til'): string {
  if (weather.tempMinC === weather.tempMaxC) return degrees(weather.tempMinC);
  return weather.tempMinC < 0
    ? `${degrees(weather.tempMinC)} ${until} ${degrees(weather.tempMaxC)}`
    : `${weather.tempMinC}–${weather.tempMaxC}`;
}
