'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { forecastWindow, tempRangeText, windowClock, type WeatherStep } from '@/lib/weather/forecastWindow';
import { WEATHER_ICONS, symbolBase, weatherIconName } from '@/lib/weather/weatherIcons';
import { loadCourseWeather } from '../weatherActions';

const YR_URL = 'https://www.yr.no/';

/**
 * #2464: the weather at the course for the round, one line under the clock on
 * «Hvor og når?» (artboard `Nyttspill-forslag-vaeret`, one line under the
 * clock by the owner's answer of 20.12), with MET's credit under it. The line
 * covers tee-off to 6 hours after («kl. 10–16: 4–7°, 1,2 mm», the owner's
 * rule of 20.12, `forecastWindow`).
 *
 * The forecast is fetched once per course; changing the day or the time picks
 * another window of it. While it loads, and whenever there is no
 * weather (no place, a day past the forecast, MET did not answer), nothing
 * stands here: no skeleton, no error.
 */
export function TeeOffWeather({
  courseId,
  teeOffIso,
  zone,
}: {
  courseId: string;
  teeOffIso: string | null;
  /** The zone the clock is in (#3099), for «kl. 10–16». */
  zone: string;
}) {
  const t = useTranslations('wizard.weather');
  const locale = useLocale();
  const [loaded, setLoaded] = useState<{ courseId: string; steps: WeatherStep[] | null } | null>(null);

  useEffect(() => {
    if (!courseId) return;
    let cancelled = false;
    loadCourseWeather(courseId)
      .then((result) => {
        if (!cancelled) setLoaded({ courseId, steps: result?.steps ?? null });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ courseId, steps: null });
      });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  const steps = loaded?.courseId === courseId ? loaded.steps : null;
  const weather = forecastWindow(steps, teeOffIso);
  if (!courseId || !weather) return null;

  const icon = WEATHER_ICONS[weatherIconName(weather.symbolCode)];
  const mm = new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'nb-NO', { maximumFractionDigits: 1 }).format(
    weather.precipMm,
  );
  // The key is MET's code, read at run time, so the typed key needs the cast
  // (as in RoundStartClient). A code MET adds later has no text yet: `has`
  // turns it into «Været for runden» instead.
  const symbolKey = `symbols.${symbolBase(weather.symbolCode)}` as Parameters<typeof t>[0];
  const label = t.has(symbolKey) ? t(symbolKey) : t('label');
  const separator = locale === 'en' ? ':' : '.';
  const windowText = t('window', {
    from: windowClock(weather.fromIso, zone, separator),
    to: windowClock(weather.toIso, zone, separator),
  });

  return (
    <div data-testid="tee-off-weather" className="mt-2 px-1">
      <p className="flex items-center gap-2">
        <span className="font-sans text-[13px] leading-[normal] tabular-nums text-muted" data-testid="tee-off-weather-window">
          {windowText}
        </span>
        <span role="img" aria-label={label} className="flex text-muted" data-testid="tee-off-weather-symbol">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {'circles' in icon && icon.circles.map((c) => <circle key={`${c.cx}-${c.cy}`} {...c} />)}
            {icon.paths.map((d) => (
              <path key={d} d={d} />
            ))}
          </svg>
        </span>
        <span className="font-sans text-[15px] font-semibold leading-[normal] tabular-nums text-text">
          {t('temp', { temp: tempRangeText(weather, t('until')) })}
        </span>
        <span aria-hidden="true" className="font-sans text-[11px] text-muted">
          ·
        </span>
        <span className="font-sans text-[11px] leading-[normal] tabular-nums text-muted">
          {t('precip', { mm })}
        </span>
      </p>
      {/* The link stays inline in the sentence, as on the artboard. Its
          padding makes the target 47 px tall without moving the lines, and
          the 16 px margin keeps that target off the weather row above. */}
      <p className="mt-4 font-sans text-xs leading-[1.45] text-muted">
        <a
          href={YR_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="-my-4 py-4 underline"
          data-testid="tee-off-weather-credit"
        >
          {t('credit')}
        </a>{' '}
        {t('creditNote')}
      </p>
    </div>
  );
}
