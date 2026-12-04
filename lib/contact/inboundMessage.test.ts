import { describe, expect, it, vi } from 'vitest';
import {
  fetchInboundMessage,
  htmlToText,
  parseFrom,
  RAW_READ_MAX,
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

  it('joins inline tags without a space, and keeps a lone < as text', () => {
    expect(htmlToText('Tørn<b>y</b> er <i>gøy</i>, 3 < 5 &amp; 2<3')).toBe('Tørny er gøy, 3 < 5 & 2<3');
  });

  it('lays out Gmail-style divs as single lines, with one blank line for <div><br></div>', () => {
    expect(htmlToText('<div dir="ltr"><div>Hei</div><div><br></div><div>Linje to</div><div>Linje tre</div></div>')).toBe(
      'Hei\n\nLinje to\nLinje tre',
    );
  });

  it('collapses white space and no-break spaces, trims lines, and allows at most one blank line', () => {
    expect(htmlToText('  <p>  Hei\n   der  </p>\n\n<br><br><br><br>&nbsp;Slutt&#160; ')).toBe('Hei der\n\nSlutt');
  });

  it('keeps table cells apart', () => {
    expect(htmlToText('<table><tr><td>Navn</td><td>Hcp</td></tr><tr><td>Kari</td><td>12,4</td></tr></table>')).toBe(
      'Navn Hcp\nKari 12,4',
    );
  });

  it('decodes Norwegian letters and other named entities, upper-case legacy forms too', () => {
    expect(htmlToText('bl&aring;b&aelig;r &Oslash;l &laquo;ja&raquo; &AMP; &hellip;')).toBe('blåbær Øl «ja» & …');
  });

  it('keeps entities that cannot be stored as text: U+0000, lone surrogates, past U+10FFFF', () => {
    expect(htmlToText('a&#0;b &#xD800; &#1114112; &#99999999999;')).toBe('a&#0;b &#xD800; &#1114112; &#99999999999;');
  });

  it('drops <head> but not <header>, and a self-closing <head/> drops nothing after it', () => {
    expect(htmlToText('<HEAD ><title>T</title></head><header>Topp</header><p>Tekst</p>')).toBe('Topp\nTekst');
    expect(htmlToText('<head/>Z')).toBe('Z');
  });

  it('skips a <style> string inside a script block', () => {
    expect(htmlToText('<script>var s="<style>";</script><p>Etter</p>')).toBe('Etter');
  });

  it('keeps the text after an unclosed <style> or comment', () => {
    expect(htmlToText('<style>Hei <b>der</b>')).toBe('Hei der');
    expect(htmlToText('<!-- [if mso] Hei')).toBe('[if mso] Hei');
    expect(htmlToText('<!-- skjult -->Synlig')).toBe('Synlig');
  });

  it('ends an empty comment where it stands', () => {
    expect(htmlToText('<!-->Synlig')).toBe('Synlig');
    expect(htmlToText('<!--->Synlig')).toBe('Synlig');
    expect(htmlToText('a<!-->b<!-- c -->d')).toBe('abd');
  });

  it("keeps Outlook's empty paragraphs as one blank line", () => {
    const outlook =
      '<p class=MsoNormal>Hei<o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p>' +
      '<p class=MsoNormal>Tekst<o:p></o:p></p>';
    expect(htmlToText(outlook)).toBe('Hei\n\nTekst');
  });

  it('adds no blank line between pretty-printed paragraphs, and a raw no-break space is a space', () => {
    expect(htmlToText('<p>a</p>\n  <p>b</p>')).toBe('a\nb');
    expect(htmlToText('Hei\u00a0der')).toBe('Hei der');
  });

  it('drops a tag cut off at the end', () => {
    expect(htmlToText('<p>Hei</p><td style="font-family:Arial;')).toBe('Hei');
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

  it('answers one Reply-To address that differs from From, with its own name', () => {
    const viaForm = { ...base, from: 'Skjema <skjema@example.com>' };
    expect(toContactMessageRow({ ...viaForm, reply_to: ['Kari Nordmann <kari@example.com>'] })).toMatchObject({
      from_address: 'kari@example.com',
      from_name: 'Kari Nordmann',
    });
    expect(toContactMessageRow({ ...viaForm, reply_to: ['kari@example.com'] })).toMatchObject({
      from_address: 'kari@example.com',
      from_name: null,
    });
  });

  it('keeps From when Reply-To is the same address, a list, or not an address', () => {
    for (const reply_to of [['OLA@example.com'], ['a@example.com', 'b@example.com'], ['ikke en adresse'], [], null]) {
      expect(toContactMessageRow({ ...base, reply_to })).toMatchObject({
        from_address: 'ola@example.com',
        from_name: 'Ola Nordmann',
      });
    }
  });

  it('falls back to the Message-ID header, then to null', () => {
    expect(
      toContactMessageRow({ ...base, message_id: null, headers: { 'Message-ID': '<h@example.com>' } }).message_id,
    ).toBe('<h@example.com>');
    expect(toContactMessageRow({ ...base, message_id: null }).message_id).toBeNull();
  });

  it('drops a Message-ID that cannot go into a reply header', () => {
    expect(toContactMessageRow({ ...base, message_id: '<a@example.com>\r\nBcc: x' }).message_id).toBeNull();
    expect(toContactMessageRow({ ...base, message_id: `<${'m'.repeat(1000)}@example.com>` }).message_id).toBeNull();
  });

  it('uses the HTML part when the text part is missing or blank', () => {
    expect(toContactMessageRow({ ...base, text: '  ', html: '<p>Fra HTML</p>' }).body_text).toBe('Fra HTML');
    expect(toContactMessageRow({ ...base, text: null, html: '<p>Fra HTML</p>' }).body_text).toBe('Fra HTML');
  });

  it('stores an empty body when the e-mail has neither text nor HTML', () => {
    expect(toContactMessageRow({ ...base, text: null, html: null }).body_text).toBe('');
  });

  it('stores no subject for an empty one, and cuts a long one to the cap', () => {
    expect(toContactMessageRow({ ...base, subject: '   ' }).subject).toBeNull();
    expect(toContactMessageRow({ ...base, subject: null }).subject).toBeNull();
    expect(toContactMessageRow({ ...base, subject: 'x'.repeat(400) }).subject).toHaveLength(CONTACT_SUBJECT_MAX);
  });

  it('removes U+0000 and lone surrogates, which Postgres text cannot store', () => {
    const row = toContactMessageRow({ ...base, subject: 'Em\u0000ne\uD800', text: 'Te\u0000kst \uDC00slutt' });
    expect(row.subject).toBe('Emne�');
    expect(row.body_text).toBe('Tekst �slutt');
  });

  it('does not split an emoji when it cuts', () => {
    const body = toContactMessageRow({ ...base, text: '😀'.repeat(CONTACT_BODY_MAX) }).body_text;
    expect(body.endsWith(TRUNCATED_NOTE)).toBe(true);
    expect(body.length).toBeLessThanOrEqual(CONTACT_BODY_MAX);
    expect(body).toBe(body.toWellFormed());
  });

  it('counts no attachments when Resend sends none', () => {
    expect(toContactMessageRow({ ...base, attachments: null }).attachment_count).toBe(0);
  });
});

describe('the cut note', () => {
  it('cuts a long text body to the cap and says so', () => {
    const body = toContactMessageRow({ ...base, text: 'y'.repeat(CONTACT_BODY_MAX + 5) }).body_text;
    expect(body).toHaveLength(CONTACT_BODY_MAX);
    expect(body.endsWith(TRUNCATED_NOTE)).toBe(true);
    expect(TRUNCATED_NOTE).toContain('[Kuttet');
  });

  it('keeps a body exactly at the cap untouched', () => {
    const text = 'z'.repeat(CONTACT_BODY_MAX);
    expect(toContactMessageRow({ ...base, text }).body_text).toBe(text);
  });

  it('cuts a long HTML body to the cap and says so', () => {
    const body = toContactMessageRow({ ...base, text: null, html: `<p>${'h'.repeat(CONTACT_BODY_MAX + 1)}</p>` })
      .body_text;
    expect(body).toHaveLength(CONTACT_BODY_MAX);
    expect(body.endsWith(TRUNCATED_NOTE)).toBe(true);
  });

  it('says so when the HTML is read in part, even when its text is short', () => {
    // Heavy markup: little text, far past the read limit.
    const cell = '<td style="font-family:Arial;font-size:14px;color:#1A2E1F;padding:4px 8px;">x</td>';
    const html = `<table><tr>${cell.repeat(Math.ceil((RAW_READ_MAX * 1.5) / cell.length))}</tr></table><p>Siste linje</p>`;
    const body = toContactMessageRow({ ...base, text: null, html }).body_text;
    expect(body.endsWith(TRUNCATED_NOTE)).toBe(true);
    expect(body).not.toContain('Siste linje');
    expect(body).not.toContain('<');
    expect(body.length).toBeLessThanOrEqual(CONTACT_BODY_MAX);
  });

  it('keeps all the text of markup-heavy HTML under the read limit, with no note', () => {
    const cell = '<td style="font-family:Arial;font-size:14px;color:#1A2E1F;padding:4px 8px;">x</td>';
    const html = `<table><tr>${cell.repeat(2500)}</tr></table><p>Siste linje</p>`;
    expect(html.length).toBeGreaterThan(4 * CONTACT_BODY_MAX);
    const body = toContactMessageRow({ ...base, text: null, html }).body_text;
    expect(body.endsWith('Siste linje')).toBe(true);
    expect(body).not.toContain('Kuttet');
  });

  it('says so when the text part is read in part', () => {
    const body = toContactMessageRow({ ...base, text: `${'t'.repeat(RAW_READ_MAX)}SLUTT` }).body_text;
    expect(body.endsWith(TRUNCATED_NOTE)).toBe(true);
  });

  it('does not count trailing white space past the read limit as cut', () => {
    const html = `<p>Kort</p>${' '.repeat(RAW_READ_MAX + 10)}`;
    expect(toContactMessageRow({ ...base, text: null, html }).body_text).toBe('Kort');
  });

  it('reads a text part from its first character, however much white space comes first', () => {
    const text = `${' \n'.repeat(RAW_READ_MAX)}Hei`;
    expect(toContactMessageRow({ ...base, text, html: '<p>HTML</p>' }).body_text).toBe('Hei');
  });

  it('stores only the note when the part read has no text at all', () => {
    const html = '<div style="x">'.repeat(RAW_READ_MAX / 10) + 'Tekst';
    expect(toContactMessageRow({ ...base, text: null, html }).body_text).toBe(TRUNCATED_NOTE.trimStart());
  });
});

// Anyone can send «Kontakt oss» anything. Each shape is about 1 MB, and each
// must convert in well under a second (#3074 evaluation D2: the old regexes
// took 3–5 s on 50–100 kB of spaces).
describe('hostile input (1 MB)', () => {
  const MB = 1_000_000;
  const fill = (unit: string) => unit.repeat(Math.ceil(MB / unit.length));
  const shapes: Record<string, string> = {
    spaces: ' '.repeat(MB),
    'spaces then a newline': `${' '.repeat(MB)}\n`,
    'tabs and CR': fill('\t\r'),
    newlines: '\n'.repeat(MB),
    'space-newline pairs': fill(' \n'),
    'unclosed <style': fill('<style '),
    'unclosed <script>': fill('<script>a'),
    'unclosed <!--': fill('<!--'),
    '<head near-misses': fill('<heada>'),
    'style blocks': fill('<STYLE>x</STYLE>'),
    '</stylex near-misses': `<style>${fill('</stylex')}`,
    '< and letters, no >': `<${'a'.repeat(MB)}`,
    '<br and spaces': `<br${' '.repeat(MB)}`,
    '</p without >': fill('</p'),
    'nested <': fill('<a<b<c<d>'),
    '> only': '>'.repeat(MB),
    '& and letters': `&${'a'.repeat(MB)}`,
    '&# and digits': `&#${'9'.repeat(MB)}`,
    '&#x and hex': `&#x${'f'.repeat(MB)}`,
    'huge numeric entities': fill('&#99999999999;'),
    'ampersands': '&'.repeat(MB),
    'upper case': 'A'.repeat(MB),
    'br tags': fill('<br>'),
    'NUL characters': '\u0000'.repeat(MB),
  };

  it.each(Object.entries(shapes))('%s: HTML part converts fast and fits the cap', (_name, html) => {
    const started = performance.now();
    const row = toContactMessageRow({ ...base, text: null, html });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(row.body_text.length).toBeLessThanOrEqual(CONTACT_BODY_MAX);
    expect(row.body_text).not.toContain('\u0000');
  });

  it.each(Object.entries(shapes))('%s: htmlToText on the whole input is linear too', (_name, html) => {
    const started = performance.now();
    htmlToText(html);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it.each(Object.entries(shapes))('%s: as text part, From, Reply-To and subject', (_name, junk) => {
    const started = performance.now();
    const row = toContactMessageRow({
      ...base,
      from: junk,
      reply_to: [junk],
      subject: junk,
      text: junk,
      message_id: junk,
      headers: { From: junk, 'Message-ID': junk },
    });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(row.body_text.length).toBeLessThanOrEqual(CONTACT_BODY_MAX);
    expect((row.subject ?? '').length).toBeLessThanOrEqual(CONTACT_SUBJECT_MAX);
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
