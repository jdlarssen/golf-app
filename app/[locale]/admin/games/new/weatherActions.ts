'use server';

import { getServerClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/url/isUuid';
import { courseWeather } from '@/lib/weather/courseWeather';
import type { WeatherStep } from '@/lib/weather/forecastWindow';

/**
 * #2464: the forecast at a course for the weather line on «Hvor og når?».
 * The web asks here with its cookie session; the app asks the route
 * `app/api/courses/[id]/weather`, which reads a Bearer token.
 *
 * Signed-in callers only, since a call can make the server look the course up
 * on the map. Every miss is `null`: no line and no error.
 */
export async function loadCourseWeather(courseId: string): Promise<{ steps: WeatherStep[] } | null> {
  if (typeof courseId !== 'string' || !isUuid(courseId)) return null;
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  return courseWeather(courseId);
}
