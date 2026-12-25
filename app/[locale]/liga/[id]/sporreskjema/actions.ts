'use server';

import { submitLeagueSurvey, type SubmitSurveyResult } from '@/lib/league/submitSurveyCore';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { getServerClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/url/isUuid';

/**
 * #3044: sends in the questionnaire. The player comes from the session; the
 * rest is decided by `submitLeagueSurvey` and the database. Whatever the answer
 * was, the page is read again: it shows the receipt, or that the form has
 * closed. Only a failure keeps the form, with the answers in it. Without a
 * session the player is told so: trying again would never help.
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
  if (result !== 'failed') {
    revalidatePath(`/liga/${leagueId}/sporreskjema`);
    revalidatePath(`/liga/${leagueId}`);
  }
  return result;
}
