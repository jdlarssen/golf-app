// #3074: turns an e-mail Resend received for «Kontakt oss» into a
// contact_messages row.
//
// The webhook (`email.received`) only carries metadata, so the text is fetched
// with GET /emails/receiving/{id} (resend.emails.receiving.get). The client is
// passed in, so tests never reach Resend.
//
// Anyone can send «Kontakt oss» anything, so every step here is linear in the
// input: one pass over the HTML, no regex that can backtrack, and a bounded
// read of each part (RAW_READ_MAX). Whatever is not stored is marked with
// TRUNCATED_NOTE, so the admin always knows the row is not the whole e-mail.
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
  reply_to?: string[] | null;
  created_at: string;
  attachments: unknown[] | null;
};

/** The slice of the Resend SDK this module needs (`resend.emails.receiving`). */
export type ReceivingClient = {
  get(id: string): Promise<{ data: ReceivedEmail | null; error: { name?: string; message?: string } | null }>;
};

export type ContactMessageInsert = TablesInsert<'contact_messages'>;

export const TRUNCATED_NOTE = '\n\n[Kuttet: e-posten var for lang. Resten er ikke lagret.]';

/**
 * How much of the text or HTML part is read at all. The conversion is linear,
 * so this only bounds the work on a hostile e-mail. It sits far above the
 * markup a real e-mail needs for CONTACT_BODY_MAX characters of text.
 */
export const RAW_READ_MAX = 25 * CONTACT_BODY_MAX;
/** How much of a header (From, Reply-To) is read. */
const HEADER_READ_MAX = 1000;
/** RFC 5322's line limit. A longer Message-ID is not one we can reply to. */
const MESSAGE_ID_MAX = 998;

// ── Text clean-up ───────────────────────────────────────────────────────────

/**
 * Postgres `text` refuses U+0000, and JSON cannot carry a lone UTF-16
 * surrogate into it. Either would fail the insert, and Resend would retry the
 * same e-mail forever.
 */
function storable(value: string): string {
  return value.replace(/\u0000/g, '').toWellFormed();
}

/** The first `max` UTF-16 units, without splitting a surrogate pair. */
function cutAt(value: string, max: number): string {
  if (value.length <= max) return value;
  const code = value.charCodeAt(max - 1);
  return value.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

/** A part read from its first non-space character, at most RAW_READ_MAX long. */
function readPart(raw: string | null): { value: string; cut: boolean } {
  if (!raw) return { value: '', cut: false };
  const start = raw.search(/\S/);
  if (start === -1) return { value: '', cut: false };
  const end = start + RAW_READ_MAX;
  // Only real content past the read limit counts as cut, not trailing space.
  return { value: raw.slice(start, end), cut: end < raw.length && /\S/.test(raw.slice(end)) };
}

/** The body cut to the cap. `cut` adds the note even when the text is short. */
function cutBody(text: string, cut: boolean): string {
  if (!cut && text.length <= CONTACT_BODY_MAX) return text;
  const kept = cutAt(text, CONTACT_BODY_MAX - TRUNCATED_NOTE.length).trimEnd();
  return kept ? kept + TRUNCATED_NOTE : TRUNCATED_NOTE.trimStart();
}

// ── HTML → text ─────────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = {
  amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', quot: '"', QUOT: '"', apos: "'",
  nbsp: '\u00a0', shy: '', zwnj: '', zwj: '',
  aelig: 'æ', AElig: 'Æ', oslash: 'ø', Oslash: 'Ø', aring: 'å', Aring: 'Å',
  auml: 'ä', Auml: 'Ä', ouml: 'ö', Ouml: 'Ö', uuml: 'ü', Uuml: 'Ü', eacute: 'é', Eacute: 'É', egrave: 'è',
  laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', euro: '€',
};

/** Tags whose whole content is dropped, each with the search for its end tag. */
const DROPPED_BLOCKS = new Map(
  ['style', 'script', 'head', 'title'].map((tag) => [tag, new RegExp(`</${tag}(?=[\\s/>]|$)`, 'gi')]),
);
/** Tags that start or end a line of their own (opening or closing). */
const BLOCKS = new Set([
  'p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'table', 'ul', 'ol', 'pre', 'hr',
]);
/** Closing tags that leave a space, so table cells do not run together. */
const CELLS = new Set(['td', 'th']);

// HTML's own white space collapses to one space. A no-break space is a space
// too, and it also marks an empty paragraph (see textWriter).
const NBSP = '\u00a0';
const IS_SPACE = /^[ \t\n\r\f]$/;
const SPACE = /[ \t\n\r\f]+/y;
const PLAIN = /[^<& \t\n\r\f\u00a0]+/y;
const ENTITY = /&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));/y;
const TAG_NAME = /\/?([a-zA-Z][a-zA-Z0-9:-]*)/y;

function decodeEntity(match: RegExpExecArray): string | null {
  const [, dec, hex, name] = match;
  if (name !== undefined) return ENTITIES[name] ?? null;
  const code = dec !== undefined ? Number(dec) : parseInt(hex, 16);
  // No U+0000, no lone surrogates, nothing past U+10FFFF: keep those as text.
  if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null;
  return String.fromCodePoint(code);
}

/** Writes the entity at `i` (or a plain `&`) and returns where reading goes on. */
function writeEntity(html: string, i: number, w: TextWriter): number {
  ENTITY.lastIndex = i;
  const match = ENTITY.exec(html);
  const decoded = match ? decodeEntity(match) : null;
  if (!match || decoded === null) {
    w.text('&');
    return i + 1;
  }
  if (decoded === NBSP) w.blank();
  else if (IS_SPACE.test(decoded)) w.space();
  else w.text(decoded);
  return i + match[0].length;
}

/**
 * Collects text the way a browser lays it out: white space collapses, lines
 * are trimmed, a block boundary ends a line once, a <br> always ends one, and
 * there is at most one blank line in a row. A block that holds only a
 * no-break space is an empty line, as Outlook writes one (<p>&nbsp;</p>).
 */
function textWriter() {
  const out: string[] = [];
  let lineHasText = false;
  let pendingSpace = false;
  let pendingBreaks = 0;
  let blankLine = false;
  const lineBreak = () => {
    pendingBreaks += 1;
    pendingSpace = false;
    lineHasText = false;
    blankLine = false;
  };
  return {
    text(chunk: string) {
      if (!chunk) return;
      if (pendingBreaks > 0 && out.length > 0) out.push(pendingBreaks > 1 ? '\n\n' : '\n');
      else if (pendingSpace && lineHasText) out.push(' ');
      out.push(chunk);
      lineHasText = true;
      pendingSpace = false;
      pendingBreaks = 0;
      blankLine = false;
    },
    space() {
      pendingSpace = true;
    },
    blank() {
      pendingSpace = true;
      if (!lineHasText) blankLine = true;
    },
    lineBreak,
    blockBoundary() {
      if (lineHasText || blankLine) lineBreak();
    },
    done: () => out.join(''),
  };
}
type TextWriter = ReturnType<typeof textWriter>;

/**
 * Plain text from an HTML-only e-mail: tags and style/script/head out, line
 * breaks from <br> and block tags, entities decoded. One pass from left to
 * right; every search starts after the previous one ended, so the work is
 * linear even for hostile input.
 *
 * Malformed HTML keeps its text: an unclosed <style> or comment drops only
 * the tag itself, never the rest of the e-mail. A tag cut off at the end (no
 * `>`) is dropped.
 */
export function htmlToText(html: string): string {
  const w = textWriter();
  const n = html.length;
  // The next `>` at or after a position. Positions only grow, so each search
  // starts past the last `>` found.
  let gt = -1;
  const nextGt = (from: number) => {
    if (gt < from) {
      const found = html.indexOf('>', from);
      gt = found === -1 ? Infinity : found;
    }
    return gt;
  };
  // End tags and comment ends known to be missing from a position on, so an
  // unclosed one is searched for once, not once per opening tag.
  const missingFrom = new Map<string, number>();
  const findFrom = (key: string, from: number, find: () => number) => {
    const missing = missingFrom.get(key);
    if (missing !== undefined && from >= missing) return -1;
    const found = find();
    if (found === -1) missingFrom.set(key, from);
    return found;
  };

  let i = 0;
  while (i < n) {
    const c = html[i];

    if (c === '<') {
      if (html.startsWith('<!--', i)) {
        // From i + 2, so «<!-->» and «<!--->» end where they stand.
        const end = findFrom('-->', i + 2, () => html.indexOf('-->', i + 2));
        i = end === -1 ? i + 4 : end + 3;
        continue;
      }
      const next = html[i + 1];
      if (next === undefined || !/[a-zA-Z/!?]/.test(next)) {
        w.text('<');
        i += 1;
        continue;
      }
      const end = nextGt(i + 1);
      if (end === Infinity) break; // a tag cut off at the end
      TAG_NAME.lastIndex = i + 1;
      const name = TAG_NAME.exec(html)?.[1].toLowerCase() ?? '';
      const closing = next === '/';
      i = end + 1;

      const closeTag = closing ? undefined : DROPPED_BLOCKS.get(name);
      if (closeTag && html[end - 1] !== '/') {
        const closeAt = findFrom(name, i, () => {
          closeTag.lastIndex = i;
          return closeTag.exec(html)?.index ?? -1;
        });
        if (closeAt !== -1) {
          const closeEnd = nextGt(closeAt + 2);
          i = closeEnd === Infinity ? n : closeEnd + 1;
        }
      } else if (name === 'br') {
        w.lineBreak();
      } else if (BLOCKS.has(name)) {
        w.blockBoundary();
      } else if (closing && CELLS.has(name)) {
        w.space();
      }
      continue;
    }

    if (c === '&') {
      i = writeEntity(html, i, w);
      continue;
    }

    SPACE.lastIndex = i;
    if (SPACE.test(html)) {
      w.space();
      i = SPACE.lastIndex;
      continue;
    }
    if (c === NBSP) {
      w.blank();
      i += 1;
      continue;
    }
    PLAIN.lastIndex = i;
    const end = PLAIN.test(html) ? PLAIN.lastIndex : i + 1;
    w.text(html.slice(i, end));
    i = end;
  }
  return w.done();
}

// ── Headers ─────────────────────────────────────────────────────────────────

/** `Ola Nordmann <ola@example.com>` → name and address; a bare address has no name. */
export function parseFrom(from: string): { address: string; name: string | null } {
  const trimmed = storable(cutAt(from, HEADER_READ_MAX)).trim();
  const open = trimmed.lastIndexOf('<');
  if (open === -1 || !trimmed.endsWith('>')) return { address: trimmed, name: null };
  const address = trimmed.slice(open + 1, -1).trim();
  if (!address || address.includes('<') || address.includes('>')) return { address: trimmed, name: null };
  const name = trimmed.slice(0, open).trim().replace(/^"([\s\S]*)"$/, '$1').trim();
  return { address, name: name || null };
}

function header(headers: Record<string, string> | null, name: string): string | null {
  if (!headers) return null;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  const value = key ? headers[key] : null;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** One plain address: one `@`, no space, no list. */
function isSingleAddress(address: string): boolean {
  return /^[^\s@,;<>"]+@[^\s@,;<>"]+$/.test(address);
}

/**
 * Who the reply goes to. A form service or mailing list sets Reply-To to the
 * person behind it, so one Reply-To address that differs from From wins, with
 * its own name (From's name would be the service's).
 */
function sender(email: ReceivedEmail): { address: string; name: string | null } {
  const { address } = parseFrom(email.from);
  const replyTo = email.reply_to?.length === 1 ? parseFrom(email.reply_to[0]) : null;
  if (replyTo && isSingleAddress(replyTo.address) && replyTo.address.toLowerCase() !== address.toLowerCase()) {
    return replyTo;
  }
  // The display name as the sender wrote it, from the From header when Resend
  // passes it on.
  const { name } = parseFrom(header(email.headers, 'from') ?? email.from);
  return { address, name };
}

/** The Message-ID the reply threads under, or null when it cannot go in a header. */
function messageId(email: ReceivedEmail): string | null {
  const id = email.message_id?.trim() || header(email.headers, 'message-id');
  if (!id || id.length > MESSAGE_ID_MAX || /[\r\n\u0000]/.test(id)) return null;
  return storable(id);
}

// ── The row ─────────────────────────────────────────────────────────────────

/** The row for one received e-mail. Fits every CHECK in 0262. */
export function toContactMessageRow(email: ReceivedEmail): ContactMessageInsert {
  const { address, name } = sender(email);
  const text = readPart(email.text);
  const body = text.value
    ? { value: storable(text.value).trimEnd(), cut: text.cut }
    : (() => {
        const html = readPart(email.html);
        return { value: storable(htmlToText(html.value)), cut: html.cut };
      })();
  const subject = email.subject ? cutAt(storable(email.subject).trim(), CONTACT_SUBJECT_MAX).trim() : '';
  return {
    resend_email_id: email.id,
    message_id: messageId(email),
    from_address: address,
    from_name: name,
    subject: subject || null,
    body_text: cutBody(body.value, body.cut),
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
