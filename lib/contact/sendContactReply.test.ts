import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { buildContactReply, replySubject, sendContactReply, threadHeaders } from './sendContactReply';
import type { MailMessage } from '@/lib/mail/send';

// Type A: the reply an admin sends to a «Kontakt oss» e-mail (#3074,
// acceptance 9). Invented recipient on example.com.

const REPLY = {
  to: 'ola@example.com',
  subject: 'Spørsmål om sletting',
  replyText: 'Hei Ola!\n\nKontoen er slettet. <b>Ikke</b> fet.',
  messageId: '<m1@example.com>',
};

afterEach(() => {
  delete process.env.RESEND_STUB_SEND;
  vi.restoreAllMocks();
});

describe('replySubject', () => {
  it.each([
    ['Spørsmål', 'Sv: Spørsmål'],
    ['Sv: Spørsmål', 'Sv: Spørsmål'],
    ['RE: Question', 'RE: Question'],
    ['  ', 'Sv: Henvendelsen din til Tørny'],
    [null, 'Sv: Henvendelsen din til Tørny'],
  ])('%s → %s', (subject, expected) => {
    expect(replySubject(subject)).toBe(expected);
  });
});

describe('threadHeaders', () => {
  it('puts the Message-ID in In-Reply-To and References, in angle brackets', () => {
    expect(threadHeaders('<m1@example.com>')).toEqual({
      'In-Reply-To': '<m1@example.com>',
      References: '<m1@example.com>',
    });
    expect(threadHeaders('bare@example.com')).toEqual({
      'In-Reply-To': '<bare@example.com>',
      References: '<bare@example.com>',
    });
  });

  it('sends no thread headers when the e-mail had no Message-ID', () => {
    expect(threadHeaders(null)).toBeUndefined();
    expect(threadHeaders('  ')).toBeUndefined();
  });
});

describe('sendContactReply', () => {
  it('sends from the Kontakt oss address with In-Reply-To = the row message_id', async () => {
    const send = vi.fn(async (_m: MailMessage) => {});
    await sendContactReply(REPLY, { send });
    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]![0];
    expect(message.from).toMatch(/^Tørny <[^@\s]+@tornygolf\.no>$/);
    expect(message.to).toBe('ola@example.com');
    expect(message.subject).toBe('Sv: Spørsmål om sletting');
    expect(message.headers).toEqual({ 'In-Reply-To': '<m1@example.com>', References: '<m1@example.com>' });
    expect(message.text).toBe('Hei Ola!\n\nKontoen er slettet. <b>Ikke</b> fet.\n');
  });

  it('escapes the reply in the HTML part', () => {
    expect(buildContactReply(REPLY).html).toContain('&lt;b&gt;Ikke&lt;/b&gt;');
  });

  it('passes a send failure on to the caller (it is not best-effort)', async () => {
    const send = vi.fn(async () => {
      throw new Error('Resend send failed: x');
    });
    await expect(sendContactReply(REPLY, { send })).rejects.toThrow('Resend send failed');
  });

  it('stub mode (staging, CI) sends nothing', async () => {
    process.env.RESEND_STUB_SEND = 'true';
    vi.spyOn(console, 'log').mockImplementation(() => {});
    process.env.RESEND_API_KEY = '';
    await expect(sendContactReply(REPLY)).resolves.toBeUndefined();
  });
});
