// native/app/src/data/courseWeather.ts
// #2464 PR 2: været på banen for værlinja i «Nytt spill».
//
// Appen spør serveren, aldri Meteorologisk institutt selv: MET krever at apper
// går via egen server, og serveren mellomlagrer svaret for alle i en time. Ruta
// slår også opp banens sted første gang (`coursePosition`).
//
// **Wire-kontrakten er frosset** i ruta. Typen for stegene er den delte
// (`lib/weather/forecastWindow.ts`), så appen og nettet regner perioden likt:
//   GET /api/courses/{id}/weather
//     200 { steps: WeatherStep[] | null }   null = ikke noe sted eller ikke noe svar
//     401 { error: 'unauthorized' } · 404 { error: 'not_found' } · 500 { error: 'failed' }
//
// Alt annet enn 200 med en liste gir `null`: ingen værlinje og ingen feilmelding,
// heller ikke uten nett.
import type { WeatherStep } from '../../../../lib/weather/forecastWindow';
import { callWebRoute } from './webApi';

function isStep(value: unknown): value is WeatherStep {
  if (value === null || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.time === 'string' &&
    typeof s.symbolCode === 'string' &&
    typeof s.tempC === 'number' &&
    typeof s.precipMm === 'number' &&
    (s.periodHours === 1 || s.periodHours === 6)
  );
}

/** Varselets steg for banen, eller `null` når det ikke finnes noe vær å vise. */
export async function fetchCourseWeather(courseId: string): Promise<WeatherStep[] | null> {
  try {
    const result = await callWebRoute(`/api/courses/${encodeURIComponent(courseId)}/weather`, 'GET');
    if (!result.ok || result.status !== 200) return null;
    const steps = result.body.steps;
    return Array.isArray(steps) && steps.length > 0 && steps.every(isStep) ? steps : null;
  } catch {
    return null;
  }
}
