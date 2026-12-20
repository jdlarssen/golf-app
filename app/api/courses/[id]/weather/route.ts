import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId } from '@/lib/api/appAuth';
import { isUuid } from '@/lib/url/isUuid';
import { courseWeather } from '@/lib/weather/courseWeather';

// #2464 PR 2: the forecast at a course for the weather line in the app's
// «Nytt spill». The web asks the server action `loadCourseWeather` with its
// cookie session; the app has a Bearer token, so it asks here. Both call
// `courseWeather`, which looks the course's place up once and keeps MET's
// answer in the shared fetch cache for an hour.
//
// Signed-in callers only: a call can make the server look a course up on the
// map. The id is in the path, never in the query (the app's rule).
//
// WIRE:
//   GET
//     200 { steps: WeatherStep[] | null }   null = no place or no answer from MET
//     401 { error: 'unauthorized' }
//     404 { error: 'not_found' }            not a course id
//     500 { error: 'failed' }

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const weather = await courseWeather(id);
    return NextResponse.json({ steps: weather?.steps ?? null });
  } catch (err) {
    console.error('[api/courses/weather] failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
