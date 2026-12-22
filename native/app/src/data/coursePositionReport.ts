// native/app/src/data/coursePositionReport.ts
// #2464 del 3: spilleren sier «Ja, bruk posisjonen», og appen sender
// telefonens omtrentlige posisjon én gang til serveren.
//
// **Wire-kontrakten er frosset** i ruta:
//   POST /api/courses/{id}/position-report  { lat, lng, accuracyM }
//     200 { changed: boolean } · 400 { error: 'invalid_body' } · 401 · 403 { error: 'not_playing' }
//     404 { error: 'not_found' } · 500 { error: 'failed' }
//
// Ingen feil vises: et svar som ikke er 200, er bare en bekreftelse som ikke
// kom fram. Serveren avrunder posisjonen til 3 desimaler før den lagres.
import { supabase } from '../supabase';
import { callWebRoute } from './webApi';

export type PositionReportResult = 'sent' | 'refused' | 'failed';

export async function sendCoursePositionReport(
  courseId: string,
  report: { lat: number; lng: number; accuracyM: number | null },
): Promise<PositionReportResult> {
  try {
    const result = await callWebRoute(`/api/courses/${encodeURIComponent(courseId)}/position-report`, 'POST', report);
    if (!result.ok) return 'failed';
    if (result.status === 200) return 'sent';
    // 403 (ikke i en runde her) og 400/404 blir ikke bedre av et nytt forsøk.
    return result.status >= 400 && result.status < 500 && result.status !== 401 ? 'refused' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Om spillerne alt har bekreftet banens sted. Kortet står ikke da. En feil gir `null`: vi vet ikke. */
export async function courseConfirmedByPlayers(courseId: string): Promise<boolean | null> {
  try {
    const { data, error } = await supabase.from('courses').select('position_source').eq('id', courseId).maybeSingle();
    if (error || !data) return null;
    return (data as { position_source: string | null }).position_source === 'players';
  } catch {
    return null;
  }
}
