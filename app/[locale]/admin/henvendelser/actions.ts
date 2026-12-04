'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin/auth';
import { expectOne } from '@/lib/supabase/affectedRows';
import { logAdminEvent } from '@/lib/admin/auditLog';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { closeContactIssue } from '@/lib/contact/githubContactIssue';
import { sendContactReply } from '@/lib/contact/sendContactReply';
import { CONTACT_REPLY_MAX } from '@/lib/contact/limits';
import { MailSendError } from '@/lib/mail/send';

/**
 * #3074: what an admin does with an e-mail to «Kontakt oss». Every action
 * writes as the admin (RLS «contact_messages admin update»), asserts the row
 * it changed (trap 2), logs the row id to the audit log (never the content),
 * and goes back to the list with a notice or an error code the page knows.
 * «Send svar» is the exception while the reply is still unsent: its errors go
 * back to the form (useActionState in ReplyForm), so the text the admin wrote
 * is kept.
 *
 * After the write, the message's GitHub issue is closed. That is best-effort:
 * a failed close leaves the action done and logs the issue number.
 */

export type ContactActionError = 'invalid' | 'not_found' | 'db';
export type ContactActionNotice = 'replied' | 'handled' | 'replied_unsaved';
/** Errors shown in the reply form, with the reply text still in it. */
export type ContactReplyError = 'invalid' | 'text_too_long' | 'send_failed' | 'send_unknown' | 'db';
export type ReplyFormState = { error: ContactReplyError | null };

async function back(result: { notice: ContactActionNotice } | { error: ContactActionError }): Promise<never> {
  const locale = await getLocale();
  revalidatePath('/admin/henvendelser');
  revalidatePath('/admin');
  const query = 'notice' in result ? `notice=${result.notice}` : `error=${result.error}`;
  // Outside every try/catch: redirect() throws NEXT_REDIRECT.
  redirect({ href: `/admin/henvendelser?${query}`, locale });
}

async function closeIssue(issueNumber: number | null) {
  if (issueNumber === null) return;
  const closed = await closeContactIssue(issueNumber);
  if (!closed.ok) console.error('[admin/henvendelser] saken ble ikke lukket', { issueNumber, reason: closed.reason });
}

type OpenRow = {
  id: string;
  from_address: string;
  subject: string | null;
  message_id: string | null;
  github_issue_number: number | null;
};

export async function sendContactReplyAction(_prev: ReplyFormState, formData: FormData): Promise<ReplyFormState> {
  const supabase = await getServerClient();
  const admin = await requireAdmin(supabase);

  const id = String(formData.get('id') ?? '');
  // A browser sends a textarea's line breaks as CRLF but counts each as one
  // character against maxLength. LF keeps the two counts equal.
  const reply = String(formData.get('reply') ?? '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!id || !reply) return { error: 'invalid' };
  if (reply.length > CONTACT_REPLY_MAX) return { error: 'text_too_long' };

  const { data: row, error: readError } = await supabase
    .from('contact_messages')
    .select('id, from_address, subject, message_id, github_issue_number')
    .eq('id', id)
    .is('handled_at', null)
    .maybeSingle<OpenRow>();
  if (readError) {
    console.error('[admin/henvendelser] lesing feilet', { id, code: readError.code });
    return { error: 'db' };
  }
  // Handled in another tab, or deleted: back to the list, which shows why.
  if (!row) return back({ error: 'not_found' });

  // Send first: a reply that did not go out is never stored as sent.
  try {
    await sendContactReply({
      to: row.from_address,
      subject: row.subject,
      replyText: reply,
      messageId: row.message_id,
    });
  } catch (err) {
    // 'unknown': the request may have reached Resend before it failed. Saying
    // «try again» there could send the reply twice.
    const unknown = err instanceof MailSendError && err.outcome === 'unknown';
    console.error('[admin/henvendelser] svaret ble ikke sendt', {
      id,
      error: err instanceof Error ? err.name : 'unknown',
      outcome: unknown ? 'unknown' : 'not_sent',
    });
    return { error: unknown ? 'send_unknown' : 'send_failed' };
  }

  let result: { notice: ContactActionNotice } | { error: ContactActionError };
  try {
    const now = new Date().toISOString();
    expectOne(
      await supabase
        .from('contact_messages')
        .update({ reply_text: reply, replied_at: now, handled_at: now, handled_by: admin.userId })
        .eq('id', id)
        // A second tab that answered first keeps its reply on the row.
        .is('handled_at', null)
        .select('id'),
      'sendContactReplyAction',
    );
    await logAdminEvent({
      actorId: admin.userId,
      actorName: admin.name ?? 'Admin',
      eventType: 'contact.replied',
      targetType: 'contact_message',
      targetId: id,
    });
    result = { notice: 'replied' };
  } catch (err) {
    // The mail went out; only the record of it is missing. Say so, so the
    // admin does not send it twice.
    console.error('[admin/henvendelser] svaret ble sendt, men ikke lagret', { id, error: err instanceof Error ? err.message : 'unknown' });
    result = { notice: 'replied_unsaved' };
  }
  await closeIssue(row.github_issue_number);
  return back(result);
}

export async function markContactHandled(formData: FormData) {
  const supabase = await getServerClient();
  const admin = await requireAdmin(supabase);

  const id = String(formData.get('id') ?? '');
  if (!id) return back({ error: 'invalid' });

  let result: { notice: ContactActionNotice } | { error: ContactActionError };
  let issueNumber: number | null = null;
  try {
    // `handled_at is null`: a second click finds no row and says so.
    const res = await supabase
      .from('contact_messages')
      .update({ handled_at: new Date().toISOString(), handled_by: admin.userId })
      .eq('id', id)
      .is('handled_at', null)
      .select('id, github_issue_number');
    if (!res.error && (res.data ?? []).length === 0) {
      result = { error: 'not_found' };
    } else {
      issueNumber = expectOne(res, 'markContactHandled').github_issue_number;
      await logAdminEvent({
        actorId: admin.userId,
        actorName: admin.name ?? 'Admin',
        eventType: 'contact.handled',
        targetType: 'contact_message',
        targetId: id,
      });
      result = { notice: 'handled' };
    }
  } catch (err) {
    console.error('[admin/henvendelser] merking feilet', { id, error: err instanceof Error ? err.message : 'unknown' });
    result = { error: 'db' };
  }
  await closeIssue(issueNumber);
  return back(result);
}
