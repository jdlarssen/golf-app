'use server';

import { submitLeagueSurvey, type SubmitSurveyResult } from '@/lib/league/submitSurveyCore';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { getServerClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/url/isUuid';

/**
 * #3044: sends in the questionnaire. The player comes from the session; the
 * rest is decided by `submitLeagueSurvey` and the database. Once an answer is
 * in, the page is read again and shows the receipt. Every other outcome leaves
 * the page alone: the form keeps the answers and says why they were not saved.
 */
export async function submitLeagueSurveyAction(
  leagueId: string,
  answers: unknown,
): Promise<SubmitSurveyResult | 'signed_out'> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return 'signed_out';
  if (!isUuid(leagueId)) return 'not_participant';

  const result = await submitLeagueSurvey(leagueId, user.id, answers);
  if (result === 'saved' || result === 'already_answered') {
    revalidatePath(`/liga/${leagueId}/sporreskjema`);
    revalidatePath(`/liga/${leagueId}`);
  }
  return result;
}
