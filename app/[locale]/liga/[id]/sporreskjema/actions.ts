'use server';

import { submitLeagueSurvey, type SubmitSurveyResult } from '@/lib/league/submitSurveyCore';
import { claimSurveyOpening } from '@/lib/league/surveyOpening';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { getAdminClient } from '@/lib/supabase/admin';
import { getServerClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/url/isUuid';

/**
 * #3044: sends in the questionnaire. The player comes from the session; the
 * rest is decided by `submitLeagueSurvey` and the database. `playerId` is who
 * the form was drawn for, and only compared: when somebody else has signed in
 * since, in another tab, nothing is sent in their name.
 *
 * Once an answer is in, the page is read again and shows the receipt. No other
 * outcome asks for that, and the form says what happened. That goes for
 * `already_answered` too: the page's receipt says «lagret», and these answers
 * were not. One exception: when the session is renewed in this same request,
 * the new cookies make Next read the page again whatever the outcome.
 */
export async function submitLeagueSurveyAction(
  leagueId: string,
  playerId: string,
  answers: unknown,
): Promise<SubmitSurveyResult | 'signed_out'> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || user.id !== playerId) return 'signed_out';
  if (!isUuid(leagueId)) return 'not_participant';

  const result = await submitLeagueSurvey(leagueId, user.id, answers);
  if (result === 'saved') {
    revalidatePath(`/liga/${leagueId}/sporreskjema`);
    revalidatePath(`/liga/${leagueId}`);
  }
  return result;
}

/**
 * The home page asks before it opens the questionnaire by itself. `true` once
 * per player and league. A failure is `false`: the home page stays as it is.
 */
export async function claimSurveyOpeningAction(leagueId: string): Promise<boolean> {
  try {
    const supabase = await getServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user || !isUuid(leagueId)) return false;
    return await claimSurveyOpening(getAdminClient(), user.id, leagueId);
  } catch (err) {
    console.error('[leagueSurvey] claiming the opening failed', err);
    return false;
  }
}
