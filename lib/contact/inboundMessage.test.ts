import { describe, expect, it, vi } from 'vitest';
import {
  fetchInboundMessage,
  htmlToText,
  parseFrom,
  toContactMessageRow,
  TRUNCATED_NOTE,
  type ReceivedEmail,
} from './inboundMessage';
import { CONTACT_BODY_MAX, CONTACT_SUBJECT_MAX } from './limits';

// Type A (logic): the Resend answer → the contact_messages row. Invented
// senders on example.com only (#3074, acceptance 14).

const base: ReceivedEmail = {
  id: 'email-1',
  from: 'Ola Nordmann <ola@example.com>',
  subject: 'Spørsmål om sletting',
  text: 'Hei, kan dere slette kontoen min?',
  html: null,
  headers: null,
  message_id: '<abc123@example.com>',
  created_at: '2026-12-04T10:00:00.000Z',
  attachments: [],
};

describe('parseFrom', () => {
  it.each([
    ['Ola Nordmann <ola@example.com>', { address: 'ola@example.com', name: 'Ola Nordmann' }],
    ['"Nordmann, Ola" <ola@example.com>', { address: 'ola@example.com', name: 'Nordmann, Ola' }],
    ['<ola@example.com>', { address: 'ola@example.com', name: null }],
    ['ola@example.com', { address: 'ola@example.com', name: null }],
    ['  ola@example.com  ', { address: 'ola@example.com', name: null }],
  ])('%s', (from, expected) => {
    expect(parseFrom(from)).toEqual(expected);
  });
});

describe('htmlToText', () => {
  it('drops tags, style and script, keeps line breaks and decodes entities', () => {
    expect(
      htmlToText(
        '<html><head><style>p{color:red}</style></head><body><p>Hei &amp; takk</p>' +
          '<div>Linje&nbsp;to<br>Linje tre</div><script>alert(1)</script>&#229;&#x2603;</body></html>',
      ),
    ).toBe('Hei & takk\nLinje to\nLinje tre\nå☃');
  });

  it('leaves an unknown entity as it is', () => {
    expect(htmlToText('a &bogus; b')).toBe('a &bogus; b');
  });
});

describe('toContactMessageRow', () => {
  it('maps every column', () => {
    expect(toContactMessageRow({ ...base, attachments: [{}, {}] })).toEqual({
      resend_email_id: 'email-1',
      message_id: '<abc123@example.com>',
      from_address: 'ola@example.com',
      from_name: 'Ola Nordmann',
      subject: 'Spørsmål om sletting',
      body_text: 'Hei, kan dere slette kontoen min?',
      attachment_count: 2,
      received_at: '2026-12-04T10:00:00.000Z',
    });
  });

  it('takes the display name from the From header when Resend passes it', () => {
    const row = toContactMessageRow({
      ...base,
      from: 'ola@example.com',
      headers: { From: 'Ola N. <ola@example.com>' },
    });
    expect(row.from_name).toBe('Ola N.');
    expect(row.from_address).toBe('ola@example.com');
  });

  it('falls back to the Message-ID header, then to null', () => {
    expect(
      toContactMessageRow({ ...base, message_id: null, headers: { 'Message-ID': '<h@example.com>' } }).message_id,
    ).toBe('<h@example.com>');
    expect(toContactMessageRow({ ...base, message_id: null }).message_id).toBeNull();
  });

  it('uses the HTML part when there is no text part', () => {
    expect(toContactMessageRow({ ...base, text: '  ', html: '<p>Fra HTML</p>' }).body_text).toBe('Fra HTML');
  });

  it('stores an empty body when the e-mail has neither text nor HTML', () => {
    expect(toContactMessageRow({ ...base, text: null, html: null }).body_text).toBe('');
  });

  it('stores no subject for an empty one, and cuts a long one to the cap', () => {
    expect(toContactMessageRow({ ...base, subject: '   ' }).subject).toBeNull();
    expect(toContactMessageRow({ ...base, subject: null }).subject).toBeNull();
    expect(toContactMessageRow({ ...base, subject: 'x'.repeat(400) }).subject).toHaveLength(CONTACT_SUBJECT_MAX);
  });

  it('cuts a long body to the cap and says so', () => {
    const body = toContactMessageRow({ ...base, text: 'y'.repeat(CONTACT_BODY_MAX + 5) }).body_text;
    expect(body).toHaveLength(CONTACT_BODY_MAX);
    expect(body.endsWith(TRUNCATED_NOTE)).toBe(true);
    expect(TRUNCATED_NOTE).toContain('Kuttet');
  });

  it('keeps a body exactly at the cap untouched', () => {
    const text = 'z'.repeat(CONTACT_BODY_MAX);
    expect(toContactMessageRow({ ...base, text }).body_text).toBe(text);
  });

  it('counts no attachments when Resend sends none', () => {
    expect(toContactMessageRow({ ...base, attachments: null }).attachment_count).toBe(0);
  });
});

describe('fetchInboundMessage', () => {
  it('builds the row from what Resend returns', async () => {
    const get = vi.fn(async () => ({ data: base, error: null }));
    const res = await fetchInboundMessage('email-1', { get });
    expect(get).toHaveBeenCalledWith('email-1');
    expect(res.ok && res.row.resend_email_id).toBe('email-1');
  });

  it('says resend_error on an error answer or a throw, and not_found on no data', async () => {
    expect(
      await fetchInboundMessage('x', { get: async () => ({ data: null, error: { name: 'not_found' } }) }),
    ).toEqual({ ok: false, reason: 'resend_error' });
    expect(
      await fetchInboundMessage('x', {
        get: async () => {
          throw new Error('nett');
        },
      }),
    ).toEqual({ ok: false, reason: 'resend_error' });
    expect(await fetchInboundMessage('x', { get: async () => ({ data: null, error: null }) })).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });
});
