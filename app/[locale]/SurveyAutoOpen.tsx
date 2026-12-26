import { surveyToOpen } from '@/lib/league/surveyOpening';
import { getAdminClient } from '@/lib/supabase/admin';
import { SurveyOpener } from './SurveyOpener';

/**
 * #3044: the questionnaire about a finished league opens by itself once, from
 * the home page. Nothing to see here. A failed read leaves the page as it is.
 */
export async function SurveyAutoOpen({ userId }: { userId: string }) {
  const leagueId = await surveyToOpen(getAdminClient(), userId).catch((err: unknown) => {
    console.error('[home] survey to open failed', err);
    return null;
  });
  return leagueId && <SurveyOpener key={leagueId} leagueId={leagueId} />;
}
