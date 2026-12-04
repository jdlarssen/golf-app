// #3074: what happens when Resend tells us an e-mail came in to «Kontakt oss».
// The inbound route (app/api/inbound/kontakt) verifies the signature and calls
// this with the Resend email_id.
//
// Steps:
//   1. Count the rows stored in the last 24 hours. At CONTACT_MESSAGES_PER_DAY
//      nothing more is stored (a flood stops here, before Resend is asked).
//   2. Fetch the e-mail from Resend and build the row.
//   3. Insert with on conflict (resend_email_id) do nothing: Resend sends the
//      webhook again when the route fails, and a retry must not make a second
//      row or a second alert.
//   4. Alert, only for a new row and while fewer than CONTACT_ALERTS_PER_DAY
//      rows came in before it: a GitHub issue with no content, and its number
//      on the row. No issue (no token, GitHub failed) → a mail with no content
//      to every admin instead.
//
// The count and the insert are two requests, not one transaction. Webhooks
// that arrive at the same moment can pass a cap by a few, and a crash between
// the insert and the alert leaves a row without one (a retry sees a duplicate).
// Both are fine here: the caps stop floods, not single e-mails, and every open
// row shows under «Trenger deg» whether it was alerted or not.
//
// Logging: only the email_id, the row id and error codes. Never the sender,
// the name, the subject or the text (acceptance 6).

import 'server-only';

import { getAdminClient } from '@/lib/supabase/admin';
import { getPrivateUserFields } from '@/lib/users/privateUserFields';
import { sendContactReceivedNotification } from '@/lib/mail/contactReceivedNotification';
import { firstName } from '@/lib/firstName';
import { CONTACT_ALERTS_PER_DAY, CONTACT_MESSAGES_PER_DAY } from './limits';
import { fetchInboundMessage, type ReceivingClient } from './inboundMessage';
import { createContactIssue, type CreateContactIssueResult } from './githubContactIssue';

const DAY_MS = 24 * 60 * 60 * 1000;

type AdminClient = ReturnType<typeof getAdminClient>;

export type ReceiveContactResult =
  | { status: 'stored'; id: string; alert: 'issue' | 'mail' | 'none' }
  | { status: 'duplicate' }
  | { status: 'over_cap' }
  | { status: 'fetch_failed' }
  | { status: 'store_failed' };

export type ReceiveContactDeps = {
  receiving: ReceivingClient;
  supabase?: AdminClient;
  createIssue?: () => Promise<CreateContactIssueResult>;
  notifyAdmins?: (supabase: AdminClient) => Promise<void>;
  now?: () => Date;
};

/** A mail with no content to every admin. Best-effort: never throws. */
export async function notifyAdminsWithoutContent(supabase: AdminClient): Promise<void> {
  try {
    const { data, error } = await supabase
      .from('users')
      .select('id, name, locale')
      .eq('is_admin', true)
      .returns<{ id: string; name: string | null; locale: string | null }[]>();
    if (error) throw error;
    const admins = data ?? [];
    const emails = await getPrivateUserFields(admins.map((a) => a.id));
    const results = await Promise.allSettled(
      admins.flatMap((a) => {
        const email = emails.get(a.id)?.email;
        return email
          ? [sendContactReceivedNotification({ to: email, adminFirstName: firstName(a.name), locale: a.locale })]
          : [];
      }),
    );
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed > 0) console.error('[receiveContactMessage] admin-varsel feilet', { failed });
  } catch (err) {
    console.error('[receiveContactMessage] admin-varsel feilet', err instanceof Error ? err.name : 'unknown');
  }
}

export async function receiveContactMessage(
  emailId: string,
  deps: ReceiveContactDeps,
): Promise<ReceiveContactResult> {
  const supabase = deps.supabase ?? getAdminClient();
  const now = deps.now?.() ?? new Date();
  const since = new Date(now.getTime() - DAY_MS).toISOString();

  const { count, error: countError } = await supabase
    .from('contact_messages')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', since);
  if (countError) {
    console.error('[receiveContactMessage] telling feilet', { emailId, code: countError.code });
    return { status: 'store_failed' };
  }
  const before = count ?? 0;
  if (before >= CONTACT_MESSAGES_PER_DAY) {
    console.error('[receiveContactMessage] over døgntaket, ikke lagret', { emailId });
    return { status: 'over_cap' };
  }

  const fetched = await fetchInboundMessage(emailId, deps.receiving);
  if (!fetched.ok) {
    console.error('[receiveContactMessage] henting feilet', { emailId, reason: fetched.reason });
    return { status: 'fetch_failed' };
  }

  const { data: inserted, error: insertError } = await supabase
    .from('contact_messages')
    .upsert(fetched.row, { onConflict: 'resend_email_id', ignoreDuplicates: true })
    .select('id');
  if (insertError) {
    console.error('[receiveContactMessage] lagring feilet', { emailId, code: insertError.code });
    return { status: 'store_failed' };
  }
  const id = inserted?.[0]?.id;
  if (!id) return { status: 'duplicate' };

  if (before >= CONTACT_ALERTS_PER_DAY) {
    console.error('[receiveContactMessage] over varseltaket, lagret uten varsel', { emailId, id });
    return { status: 'stored', id, alert: 'none' };
  }

  const issue = await (deps.createIssue ?? createContactIssue)();
  if (issue.ok) {
    const { data: updated, error: updateError } = await supabase
      .from('contact_messages')
      .update({ github_issue_number: issue.number })
      .eq('id', id)
      .select('id');
    if (updateError || (updated ?? []).length !== 1) {
      console.error('[receiveContactMessage] saksnummeret ble ikke lagret', {
        id,
        issue: issue.number,
        code: updateError?.code ?? 'zero_rows',
      });
    }
    return { status: 'stored', id, alert: 'issue' };
  }

  await (deps.notifyAdmins ?? notifyAdminsWithoutContent)(supabase);
  return { status: 'stored', id, alert: 'mail' };
}
