// #3074: an admin's answer to an e-mail that came in to «Kontakt oss».
//
// It goes through the one Resend door (sendMail) from CONTACT_EMAIL, so the
// sender sees it come from the address they wrote to, and their answer goes
// back there. In-Reply-To and References carry the original Message-ID, so
// the sender's mail program threads it under their own e-mail.
//
// Not best-effort: the caller stores the reply only after this resolves, and
// a throw becomes an error on the admin page. Nothing is sent without an
// admin pressing «Send svar»; this module is never called by the route.

import 'server-only';

import { CONTACT_EMAIL } from '@/lib/legal/terms';
import { escapeHtml } from '@/lib/mail/escapeHtml';
import { sendMail, type MailMessage } from '@/lib/mail/send';

export const CONTACT_REPLY_FROM = `Tørny <${CONTACT_EMAIL}>`;
const FALLBACK_SUBJECT = 'Henvendelsen din til Tørny';

export type ContactReply = {
  /** The sender of the original e-mail. */
  to: string;
  /** The original subject, or null when it had none. */
  subject: string | null;
  replyText: string;
  /** The original Message-ID, or null when Resend had none. */
  messageId: string | null;
};

/** «Sv: <emne>», without stacking a second «Sv:» or «Re:». */
export function replySubject(subject: string | null): string {
  const base = subject?.trim() || FALLBACK_SUBJECT;
  return /^(sv|re|aw)\s*:/i.test(base) ? base : `Sv: ${base}`;
}

/** In-Reply-To and References for the original Message-ID, in angle brackets. */
export function threadHeaders(messageId: string | null): Record<string, string> | undefined {
  const id = messageId?.trim();
  if (!id) return undefined;
  const bracketed = id.startsWith('<') ? id : `<${id}>`;
  return { 'In-Reply-To': bracketed, References: bracketed };
}

export function buildContactReply(reply: ContactReply): MailMessage {
  const text = reply.replyText.trim();
  return {
    from: CONTACT_REPLY_FROM,
    to: reply.to,
    subject: replySubject(reply.subject),
    text: `${text}\n`,
    html:
      '<!DOCTYPE html><html lang="no"><head><meta charset="utf-8"></head>' +
      '<body style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;font-size:15px;line-height:1.5;color:#1A2E1F;">' +
      `<div style="white-space:pre-wrap;">${escapeHtml(text)}</div>` +
      '</body></html>',
    headers: threadHeaders(reply.messageId),
  };
}

/** Sends the reply. Throws when Resend did not take it. */
export async function sendContactReply(
  reply: ContactReply,
  deps: { send?: (message: MailMessage) => Promise<void> } = {},
): Promise<void> {
  const message = buildContactReply(reply);
  // Staging and CI: RESEND_STUB_SEND=true skips Resend, as for invitations.
  // Prod never sets it.
  if (!deps.send && process.env.RESEND_STUB_SEND === 'true') {
    console.log('[sendContactReply] stub mode — skipping Resend send');
    return;
  }
  await (deps.send ?? sendMail)(message);
}
