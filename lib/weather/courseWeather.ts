import 'server-only';
import { coursePosition } from '@/lib/geo/coursePosition';
import type { WeatherStep } from './forecastWindow';
import { locationforecast } from './locationforecast';

/**
 * The forecast at a course (#2464): its place, then MET's steps. `null` when
 * the course has no place or MET gave nothing; the caller shows no line.
 * The web's server action and the app's route both call this.
 */
export async function courseWeather(courseId: string): Promise<{ steps: WeatherStep[] } | null> {
  const place = await coursePosition(courseId);
  if (!place) return null;
  const steps = await locationforecast(place.lat, place.lng);
  return steps?.length ? { steps } : null;
}
