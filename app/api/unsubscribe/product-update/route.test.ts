import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * Unit tests for the public product-update unsubscribe endpoint (#202).
 *
 * #2054: the users write must hit a row. A signed token for a user that no
 * longer exists (hard-deleted account) must not answer «Du er meldt av».
 *
 * Audit 20.11: a GET never unsubscribes. Mail scanners open links, so the link
 * shows a page with a button, and only the POST behind it (or the mail
 * client's RFC 8058 one-click POST) writes.
 */

vi.mock('server-only', () => ({}));

let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

const verifyMock = vi.fn();
vi.mock('@/lib/productUpdates/unsubscribeToken', () => ({
  verifyUnsubToken: (token: string) => verifyMock(token),
}));

import { unsubscribeLink } from '@/lib/mail/unsubscribe';
import { GET, POST } from './route';

/** The switch on Profil (#3044): the page calls the choice by the same name. */
const CHOICE = no.profile.monthlyDigestTitle.toLowerCase();
/** …and says that the questionnaire itself still comes. */
const STILL = no.profile.monthlyDigestSubtitle;

const USER_ID = '00000000-0000-4000-8000-000000000001';

function req(method: 'GET' | 'POST', token = 'tok'): NextRequest {
  return new NextRequest(`https://tornygolf.no/api/unsubscribe/product-update?token=${token}`, {
    method,
  });
}

/** The POST the page's button sends: the token in the URL, `page=1` in the form. */
function buttonPost(token = 'tok'): NextRequest {
  return new NextRequest(`https://tornygolf.no/api/unsubscribe/product-update?token=${token}`, {
    method: 'POST',
    body: new URLSearchParams({ page: '1' }),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  });
}

/** The RFC 8058 one-click POST a mail client sends. */
function oneClickPost(token = 'tok'): NextRequest {
  return new NextRequest(`https://tornygolf.no/api/unsubscribe/product-update?token=${token}`, {
    method: 'POST',
    body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  verifyMock.mockReturnValue({ userId: USER_ID });
});

describe('product-update unsubscribe — a GET never writes (audit 20.11)', () => {
  it('valid token → GET 200 with a button that posts back, and users is never touched', async () => {
    adminMock = buildSupabaseMock([]);
    const res = await GET(req('GET'));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<form method="post" action="/api/unsubscribe/product-update?token=tok">');
    expect(html).toContain('<input type="hidden" name="page" value="1">');
    expect(html).toContain(`Vil du melde deg av ${CHOICE}?`);
    expect(html).toContain(STILL);
    expect(html).not.toContain('Du er meldt av');
    expect(adminMock.from).not.toHaveBeenCalled();
  });

  it('the token is escaped in the form', async () => {
    adminMock = buildSupabaseMock([]);
    const res = await GET(req('GET', encodeURIComponent('a"b<c')));
    expect(await res.text()).toContain('action="/api/unsubscribe/product-update?token=a%22b%3Cc"');
  });

  it('invalid token → GET 400 «Lenken er ugyldig», no button', async () => {
    adminMock = buildSupabaseMock([]);
    verifyMock.mockReturnValue(null);
    const res = await GET(req('GET'));
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('Lenken er ugyldig');
    expect(html).not.toContain('<form');
  });
});

describe('product-update unsubscribe — the users write must hit the row (#2054)', () => {
  it('the button: valid token and 1 row → 200 «Du er meldt av»', async () => {
    adminMock = buildSupabaseMock([{ data: [{ id: USER_ID }], error: null }]);
    const res = await POST(buttonPost());
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`Du er meldt av ${CHOICE}`);
    expect(html).toContain(STILL);
    expect(adminMock.__fromCalls.map((c) => c.method)).toEqual(['update', 'eq', 'select']);
  });

  it('one-click: valid token and 1 row → 200 with an empty body', async () => {
    adminMock = buildSupabaseMock([{ data: [{ id: USER_ID }], error: null }]);
    const res = await POST(oneClickPost());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
  });

  it('a bare POST (no body) still unsubscribes', async () => {
    adminMock = buildSupabaseMock([{ data: [{ id: USER_ID }], error: null }]);
    const res = await POST(req('POST'));
    expect(res.status).toBe(200);
  });

  it('the button: 0 rows → 404 with the account-not-found text', async () => {
    adminMock = buildSupabaseMock([{ data: [], error: null }]);
    const res = await POST(buttonPost());
    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).toContain('Vi finner ikke kontoen din');
    expect(html).not.toContain('Du er meldt av');
  });

  it('one-click: 0 rows → 404', async () => {
    adminMock = buildSupabaseMock([{ data: [], error: null }]);
    const res = await POST(oneClickPost());
    expect(res.status).toBe(404);
  });

  it.each([
    ['no', null, 'Noe gikk galt', 'Lenken er ugyldig', '>Meld meg av</button>'],
    ['en', 'en', 'Something went wrong', 'The link is invalid', '>Unsubscribe</button>'],
  ])('the button: DB error → 500, «something went wrong» and the button again (%s)', async (_, locale, said, never, button) => {
    adminMock = buildSupabaseMock([{ data: null, error: { message: 'boom' } }]);
    const { url } = unsubscribeLink('tok', locale);
    const res = await POST(new NextRequest(url, { method: 'POST', body: new URLSearchParams({ page: '1' }) }));
    expect(res.status).toBe(500);
    const html = await res.text();
    expect(html).toContain(said);
    expect(html).not.toContain(never);
    expect(html).toContain(button);
    expect(html).toContain(`<form method="post" action="${new URL(url).pathname}${new URL(url).search.replaceAll('&', '&amp;')}">`);
  });

  it('one-click: DB error → 500, so the mail client can try again', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: { message: 'boom' } }]);
    const res = await POST(oneClickPost());
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('');
  });

  it('invalid token → POST 400, and users is never touched', async () => {
    adminMock = buildSupabaseMock([]);
    verifyMock.mockReturnValue(null);
    const post = await POST(oneClickPost());
    expect(post.status).toBe(400);
    expect(adminMock.from).not.toHaveBeenCalled();
  });
});

describe('product-update unsubscribe — the page is in the language of the mail (#3174)', () => {
  const request = (url: string, init?: ConstructorParameters<typeof NextRequest>[1]) => new NextRequest(url, init);
  /** What the button posts to: the form's own address, on the same site. */
  const formAction = (html: string) =>
    new URL(html.match(/action="([^"]+)"/)![1].replaceAll('&amp;', '&'), 'https://tornygolf.no').href;
  const press = (url: string) =>
    POST(request(url, { method: 'POST', body: new URLSearchParams({ page: '1' }) }));

  it('the link from an English mail: English before and after the button', async () => {
    adminMock = buildSupabaseMock([{ data: [{ id: USER_ID }], error: null }]);
    const asked = await (await GET(request(unsubscribeLink('to+k', 'en').url))).text();
    expect(asked).toContain('<html lang="en">');
    expect(asked).toContain(`Do you want to unsubscribe from the ${en.profile.monthlyDigestTitle.toLowerCase()}?`);
    expect(asked).toContain(en.profile.monthlyDigestSubtitle);
    expect(asked).toContain('>Unsubscribe</button>');

    const answer = await press(formAction(asked));
    expect(verifyMock).toHaveBeenLastCalledWith('to+k');
    expect(answer.status).toBe(200);
    const done = await answer.text();
    expect(done).toContain('You have unsubscribed');
    expect(done).toContain('<a href="https://tornygolf.no/en/profile">your profile</a>');
  });

  it('no row and an invalid link are in English too', async () => {
    adminMock = buildSupabaseMock([{ data: [], error: null }]);
    const { url } = unsubscribeLink('tok', 'en');
    expect(await (await press(url)).text()).toContain('find your account');
    verifyMock.mockReturnValue(null);
    expect(await (await GET(request(url))).text()).toContain('The link is invalid');
  });

  it.each([null, undefined, 'no', 'xx'])('a mail in Norwegian (%s) has the same link as before', (locale) => {
    expect(unsubscribeLink('tok', locale).url).toBe('https://tornygolf.no/api/unsubscribe/product-update?token=tok');
  });

  it('a language Tørny does not have: Norwegian', async () => {
    const html = await (await GET(request('https://tornygolf.no/api/unsubscribe/product-update?token=tok&locale=xx'))).text();
    expect(html).toContain('<html lang="nb">');
    expect(html).toContain(`Vil du melde deg av ${CHOICE}?`);
  });

  it('the one-click address in the mail header works with the language in it', async () => {
    adminMock = buildSupabaseMock([{ data: [{ id: USER_ID }], error: null }]);
    const { url, headers } = unsubscribeLink('tok', 'en');
    expect(headers['List-Unsubscribe']).toBe(`<${url}>`);
    const res = await POST(
      request(url, { method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }) }),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
  });
});
