import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId } from '@/lib/api/appAuth';
import { resolveCoursePosition, type CoursePlace } from '@/lib/geo/resolveCoursePosition';
import { getAdminClient } from '@/lib/supabase/admin';
import { expectAffected } from '@/lib/supabase/affectedRows';
import { isUuid } from '@/lib/url/isUuid';

// #2464 part 3: a player on the course says «Ja, bruk posisjonen», and the app
// sends the phone's approximate place once. The server keeps it rounded to 3
// decimals (about 100 m) in course_position_reports (0273) and lets
// `resolveCoursePosition` confirm or correct the course's place.
//
// Only a player in a round that is going on at this course may report: the
// place has to come from someone standing there. The user id comes from the
// token alone; the course id from the path. Everything is written with the
// service role, because players never write the table or the place (0269,
// 0273).
//
// WIRE:
//   POST { lat: number, lng: number, accuracyM?: number | null }
//     200 { changed: boolean }   changed = the course's place was set or moved
//     400 { error: 'invalid_body' }
//     401 { error: 'unauthorized' }
//     403 { error: 'not_playing' }   no round going on at this course for the caller
//     404 { error: 'not_found' }
//     500 { error: 'failed' }

const round3 = (n: number) => Math.round(n * 1e3) / 1e3;

function readBody(body: unknown): { lat: number; lng: number; accuracyM: number | null } | null {
  if (body === null || typeof body !== 'object') return null;
  const { lat, lng, accuracyM } = body as Record<string, unknown>;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (accuracyM !== undefined && accuracyM !== null && (typeof accuracyM !== 'number' || !(accuracyM >= 0))) return null;
  return { lat, lng, accuracyM: typeof accuracyM === 'number' ? accuracyM : null };
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const report = readBody(await request.json().catch(() => null));
    if (!report) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });

    const admin = getAdminClient();
    const { data: games, error: gamesError } = await admin
      .from('games')
      .select('id')
      .eq('course_id', id)
      .eq('status', 'active');
    if (gamesError) throw new Error(gamesError.message);
    const gameIds = (games ?? []).map((g) => g.id);
    if (gameIds.length === 0) return NextResponse.json({ error: 'not_playing' }, { status: 403 });
    const { data: seats, error: seatsError } = await admin
      .from('game_players')
      .select('game_id')
      .eq('user_id', userId)
      .in('game_id', gameIds)
      .is('withdrawn_at', null)
      .limit(1);
    if (seatsError) throw new Error(seatsError.message);
    if (!seats?.length) return NextResponse.json({ error: 'not_playing' }, { status: 403 });

    expectAffected(
      await admin
        .from('course_position_reports')
        .upsert(
          {
            course_id: id,
            user_id: userId,
            lat: round3(report.lat),
            lng: round3(report.lng),
            accuracy_m: report.accuracyM,
            created_at: new Date().toISOString(),
          },
          { onConflict: 'course_id,user_id' },
        )
        .select('course_id'),
      'position-report upsert',
    );

    const [{ data: course, error: courseError }, { data: reports, error: reportsError }] = await Promise.all([
      admin.from('courses').select('lat, lng, position_source').eq('id', id).maybeSingle(),
      admin.from('course_position_reports').select('lat, lng').eq('course_id', id),
    ]);
    if (courseError) throw new Error(courseError.message);
    if (reportsError) throw new Error(reportsError.message);
    if (!course) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const place: CoursePlace | null =
      course.lat != null && course.lng != null
        ? { lat: course.lat, lng: course.lng, source: course.position_source === 'players' ? 'players' : 'osm' }
        : null;
    const next = resolveCoursePosition(place, reports ?? []);
    const changed =
      next !== null && (place === null || place.lat !== next.lat || place.lng !== next.lng || place.source !== 'players');
    if (next && changed) {
      expectAffected(
        await admin
          .from('courses')
          .update({ lat: next.lat, lng: next.lng, position_source: 'players', position_checked_at: new Date().toISOString() })
          .eq('id', id)
          .select('id'),
        'position-report course place',
      );
    }
    return NextResponse.json({ changed });
  } catch (err) {
    console.error('[api/courses/position-report] failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
