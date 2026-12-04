// #3074: turns an e-mail Resend received for «Kontakt oss» into a
// contact_messages row.
//
// The webhook (`email.received`) only carries metadata, so the text is fetched
// with GET /emails/receiving/{id} (resend.emails.receiving.get). The client is
// passed in, so tests never reach Resend.
//
// Nothing here logs: the e-mail's sender, name, subject and text never reach
// a log line (contract #3074, acceptance 6).

import type { TablesInsert } from '@/lib/database.types';
import { CONTACT_BODY_MAX, CONTACT_SUBJECT_MAX } from './limits';

/** The fields we read from Resend's received e-mail. */
export type ReceivedEmail = {
  id: string;
  from: string;
  subject: string | null;
  text: string | null;
  html: string | null;
  headers: Record<string, string> | null;
  message_id: string | null;
  created_at: string;
  attachments: unknown[] | null;
};

/** The slice of the Resend SDK this module needs (`resend.emails.receiving`). */
export type ReceivingClient = {
  get(id: string): Promise<{ data: ReceivedEmail | null; error: { name?: string; message?: string } | null }>;
};

export type ContactMessageInsert = TablesInsert<'contact_messages'>;

export const TRUNCATED_NOTE = `\n\n[Kuttet: e-posten var lengre enn ${CONTACT_BODY_MAX.toLocaleString('nb-NO')} tegn.]`;

/** `Ola Nordmann <ola@example.com>` → name and address; a bare address has no name. */
export function parseFrom(from: string): { address: string; name: string | null } {
  const trimmed = from.trim();
  const match = trimmed.match(/^(.*?)\s*<([^<>]+)>\s*$/);
  if (!match) return { address: trimmed, name: null };
  const name = match[1].trim().replace(/^"(.*)"$/, '$1').trim();
  return { address: match[2].trim(), name: name || null };
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Plain text from an HTML-only e-mail: tags out, line breaks kept. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
      if (code[0] === '#') {
        const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
        return Number.isFinite(n) ? String.fromCodePoint(n) : whole;
      }
      return ENTITIES[code.toLowerCase()] ?? whole;
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function header(headers: Record<string, string> | null, name: string): string | null {
  if (!headers) return null;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  const value = key ? headers[key] : null;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function cutBody(text: string): string {
  if (text.length <= CONTACT_BODY_MAX) return text;
  return text.slice(0, CONTACT_BODY_MAX - TRUNCATED_NOTE.length) + TRUNCATED_NOTE;
}

/** The row for one received e-mail. Fits every CHECK in 0262. */
export function toContactMessageRow(email: ReceivedEmail): ContactMessageInsert {
  const { address } = parseFrom(email.from);
  // The display name as the sender wrote it, from the From header when Resend
  // passes it on.
  const { name } = parseFrom(header(email.headers, 'from') ?? email.from);
  const body = email.text?.trim() ? email.text.trim() : email.html ? htmlToText(email.html) : '';
  const subject = email.subject?.trim() ? email.subject.trim().slice(0, CONTACT_SUBJECT_MAX) : null;
  return {
    resend_email_id: email.id,
    message_id: email.message_id?.trim() || header(email.headers, 'message-id'),
    from_address: address,
    from_name: name,
    subject,
    body_text: cutBody(body),
    attachment_count: email.attachments?.length ?? 0,
    received_at: email.created_at,
  };
}

export type FetchInboundResult =
  | { ok: true; row: ContactMessageInsert }
  | { ok: false; reason: 'not_found' | 'resend_error' };

/** Fetches the e-mail from Resend and builds the row. Never throws. */
export async function fetchInboundMessage(
  emailId: string,
  client: ReceivingClient,
): Promise<FetchInboundResult> {
  try {
    const { data, error } = await client.get(emailId);
    if (error) return { ok: false, reason: 'resend_error' };
    if (!data) return { ok: false, reason: 'not_found' };
    return { ok: true, row: toContactMessageRow(data) };
  } catch {
    return { ok: false, reason: 'resend_error' };
  }
}
