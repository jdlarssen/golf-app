import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId } from '@/lib/api/appAuth';
import { roundCanReportPosition } from '@/lib/geo/reportWindow';
import { resolveCoursePosition, type CoursePlace } from '@/lib/geo/resolveCoursePosition';
import { getAdminClient } from '@/lib/supabase/admin';
import { expectAffected } from '@/lib/supabase/affectedRows';
import { isUuid } from '@/lib/url/isUuid';

// #2464 part 3: a player on the course says «Ja, bruk posisjonen», and the app
// sends the phone's approximate place once. The server keeps it rounded to 3
// decimals (about 100 m) in course_position_reports (0273) and lets
// `resolveCoursePosition` confirm or correct the course's place.
//
// Only a player in a round that is going on at this course today, outside a
// simulator league, may report (`roundCanReportPosition`): the place has to
// come from someone standing there. The user id comes from the
// token alone; the course id from the path. Everything is written with the
// service role, because players never write the table or the place (0269,
// 0273).
//
// WIRE:
//   POST { lat: number, lng: number }   (any other field is ignored)
//     200 { changed: boolean }   changed = the course's place was set or moved
//     400 { error: 'invalid_body' }
//     401 { error: 'unauthorized' }
//     403 { error: 'not_playing' }   no round today at this course for the caller (also a uuid that is no course)
//     404 { error: 'not_found' }     not a uuid
//     500 { error: 'failed' }

const round3 = (n: number) => Math.round(n * 1e3) / 1e3;

function readBody(body: unknown): { lat: number; lng: number } | null {
  if (body === null || typeof body !== 'object') return null;
  const { lat, lng } = body as Record<string, unknown>;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

type Admin = ReturnType<typeof getAdminClient>;

/** The game ids, of those given, that belong to a simulator league. */
async function simulatorGames(admin: Admin, games: Array<{ id: string; league_round_id: string | null }>): Promise<Set<string>> {
  const roundIds = [...new Set(games.map((g) => g.league_round_id).filter((r): r is string => r !== null))];
  if (roundIds.length === 0) return new Set();
  const { data: rounds, error } = await admin.from('league_rounds').select('id, league_id').in('id', roundIds);
  if (error) throw new Error(error.message);
  const leagueIds = [...new Set((rounds ?? []).map((r) => r.league_id))];
  const { data: leagues, error: leaguesError } = await admin.from('leagues').select('id, is_simulator').in('id', leagueIds);
  if (leaguesError) throw new Error(leaguesError.message);
  const simulatorLeagues = new Set((leagues ?? []).filter((l) => l.is_simulator).map((l) => l.id));
  const simulatorRounds = new Set((rounds ?? []).filter((r) => simulatorLeagues.has(r.league_id)).map((r) => r.id));
  return new Set(games.filter((g) => g.league_round_id && simulatorRounds.has(g.league_round_id)).map((g) => g.id));
}

/** The caller sits, not withdrawn, in a round going on at this course today (`roundCanReportPosition`). */
async function playingHereToday(admin: Admin, courseId: string, userId: string): Promise<boolean> {
  const { data: games, error: gamesError } = await admin
    .from('games')
    .select('id, scheduled_tee_off_at, created_at, league_round_id')
    .eq('course_id', courseId)
    .eq('status', 'active');
  if (gamesError) throw new Error(gamesError.message);
  const simulator = await simulatorGames(admin, games ?? []);
  const now = Date.now();
  const gameIds = (games ?? [])
    .filter((g) =>
      roundCanReportPosition(
        { teeOffAt: g.scheduled_tee_off_at, createdAt: g.created_at, simulator: simulator.has(g.id) },
        now,
      ),
    )
    .map((g) => g.id);
  if (gameIds.length === 0) return false;
  const { data: seats, error: seatsError } = await admin
    .from('game_players')
    .select('game_id')
    .eq('user_id', userId)
    .in('game_id', gameIds)
    .is('withdrawn_at', null)
    .limit(1);
  if (seatsError) throw new Error(seatsError.message);
  return (seats?.length ?? 0) > 0;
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
    if (!(await playingHereToday(admin, id, userId))) {
      return NextResponse.json({ error: 'not_playing' }, { status: 403 });
    }

    expectAffected(
      await admin
        .from('course_position_reports')
        .upsert(
          {
            course_id: id,
            user_id: userId,
            lat: round3(report.lat),
            lng: round3(report.lng),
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
