'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { requireAdmin } from '@/lib/admin/auth';
import { logAdminEvent, type AdminAuditEventType } from '@/lib/admin/auditLog';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import {
  finishLeagueSurveySend,
  openLeagueSurvey,
  remindLeagueSurvey,
  type SurveySendResult,
} from '@/lib/notifications/leagueSurveyNotices';
import { getAdminClient } from '@/lib/supabase/admin';
import { getServerClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/url/isUuid';

/**
 * #3044: the global admin sends the questionnaire, reminds once, and finishes a
 * send that stopped halfway. The locks against sending twice are in `leagueSurveyNotices`; here is who may, the audit
 * row, and the way back to the page with what happened.
 */

async function sendAndReturn(
  formData: FormData,
  send: typeof openLeagueSurvey,
  notice: 'sent' | 'finished' | 'reminded',
  eventType: AdminAuditEventType,
): Promise<never> {
  const admin = await requireAdmin(await getServerClient());
  const locale = await getLocale();
  const leagueId = String(formData.get('league_id') ?? '');
  // Our own forms send a league id; anything else has no page to go back to.
  if (!isUuid(leagueId)) return redirect({ href: '/admin/liga', locale });

  let result: SurveySendResult | { ok: false; error: 'failed' };
  try {
    result = await send(getAdminClient(), leagueId, Date.now());
  } catch (err) {
    console.error('[admin/liga/sporreskjema] send failed', { leagueId, notice, err });
    result = { ok: false, error: 'failed' };
  }
  if (result.ok) {
    await logAdminEvent({
      actorId: admin.userId,
      actorName: admin.name ?? 'Admin',
      eventType,
      targetType: 'league',
      targetId: leagueId,
      payload: { sent: result.sent, mailed: result.mailed },
    });
  }
  const path = `/admin/liga/${leagueId}/sporreskjema`;
  revalidatePath(path);
  // Outside the try: redirect() throws NEXT_REDIRECT.
  const query = result.ok ? `notice=${notice}&count=${result.sent}&mails=${result.mailed}` : `error=${result.error}`;
  return redirect({ href: `${path}?${query}`, locale });
}

export async function sendLeagueSurveyAction(formData: FormData) {
  await sendAndReturn(formData, openLeagueSurvey, 'sent', 'league.survey_sent');
}

export async function finishLeagueSurveySendAction(formData: FormData) {
  await sendAndReturn(formData, finishLeagueSurveySend, 'finished', 'league.survey_sent');
}

export async function remindLeagueSurveyAction(formData: FormData) {
  await sendAndReturn(formData, remindLeagueSurvey, 'reminded', 'league.survey_reminded');
}
