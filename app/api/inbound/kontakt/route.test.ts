import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// #3074 (acceptance 2, 5 and 6): the inbound webhook's answers. The Svix
// check itself is Resend's code (webhooks.verify); this locks what the route
// does around it. receiveContactMessage has its own tests.

const { verifyMock, receiveMock, receivingGet } = vi.hoisted(() => ({
  verifyMock: vi.fn(),
  receiveMock: vi.fn(),
  receivingGet: vi.fn(),
}));

vi.mock('resend', () => ({
  Resend: class {
    webhooks = { verify: verifyMock };
    emails = { receiving: { get: receivingGet } };
  },
}));
vi.mock('@/lib/contact/receiveContactMessage', () => ({
  receiveContactMessage: (...a: unknown[]) => receiveMock(...a),
}));

import { POST } from './route';

const SECRETS = ['Ola Nordmann', 'ola@example.com', 'Hemmelig emne'];
const PAYLOAD = JSON.stringify({
  type: 'email.received',
  created_at: '2026-12-04T10:00:00.000Z',
  data: { email_id: 'email-1', from: 'Ola Nordmann <ola@example.com>', subject: 'Hemmelig emne', to: [] },
});
const SIGNED = { 'svix-id': 'msg_1', 'svix-timestamp': '1796400000', 'svix-signature': 'v1,abc' };

function call(headers: Record<string, string> = SIGNED, body = PAYLOAD) {
  return POST(new NextRequest('https://tornygolf.no/api/inbound/kontakt', { method: 'POST', headers, body }));
}

let logSpies: ReturnType<typeof vi.spyOn>[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  process.env.RESEND_INBOUND_WEBHOOK_SECRET = 'whsec_test';
  process.env.RESEND_API_KEY = 're_test';
  delete process.env.RESEND_INBOUND_API_KEY;
  verifyMock.mockImplementation(({ payload }: { payload: string }) => JSON.parse(payload));
  receiveMock.mockResolvedValue({ status: 'stored', id: 'row-1', alert: 'issue' });
  logSpies = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  // Acceptance 6: no log line carries the sender, the name or the subject.
  const logged = JSON.stringify(logSpies.flatMap((s) => s.mock.calls));
  for (const secret of SECRETS) expect(logged).not.toContain(secret);
  vi.restoreAllMocks();
});

describe('POST /api/inbound/kontakt', () => {
  it('verifies the raw body and hands the email_id on: 200', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(verifyMock).toHaveBeenCalledWith({
      payload: PAYLOAD,
      headers: { id: 'msg_1', timestamp: '1796400000', signature: 'v1,abc' },
      webhookSecret: 'whsec_test',
    });
    expect(receiveMock).toHaveBeenCalledWith('email-1', { receiving: expect.objectContaining({ get: receivingGet }) });
  });

  it('a bad signature is 401 and stores nothing', async () => {
    verifyMock.mockImplementation(() => {
      throw new Error('No matching signature found');
    });
    expect((await call()).status).toBe(401);
    expect(receiveMock).not.toHaveBeenCalled();
  });

  it('missing Svix headers are 401 without a verify attempt', async () => {
    expect((await call({ 'svix-id': 'msg_1' })).status).toBe(401);
    expect(verifyMock).not.toHaveBeenCalled();
    expect(receiveMock).not.toHaveBeenCalled();
  });

  it('no secret is 503 and stores nothing', async () => {
    delete process.env.RESEND_INBOUND_WEBHOOK_SECRET;
    expect((await call()).status).toBe(503);
    expect(verifyMock).not.toHaveBeenCalled();
    expect(receiveMock).not.toHaveBeenCalled();
  });

  it('a malformed secret is 503 with its own log line, not «bad signature»', async () => {
    process.env.RESEND_INBOUND_WEBHOOK_SECRET = 'whsec_ikke base64!';
    expect((await call()).status).toBe(503);
    expect(verifyMock).not.toHaveBeenCalled();
    expect(receiveMock).not.toHaveBeenCalled();
    const logged = JSON.stringify(logSpies.flatMap((spy) => spy.mock.calls));
    expect(logged).toContain('malformed webhook secret');
    expect(logged).not.toContain('ikke base64');
  });

  it('no API key at all is 503', async () => {
    delete process.env.RESEND_API_KEY;
    expect((await call()).status).toBe(503);
    expect(receiveMock).not.toHaveBeenCalled();
  });

  it('another event type is 200 and does nothing', async () => {
    const res = await call(SIGNED, JSON.stringify({ type: 'email.delivered', data: { email_id: 'x' } }));
    expect(res.status).toBe(200);
    expect(receiveMock).not.toHaveBeenCalled();
  });

  it.each([
    ['duplicate', 200],
    ['over_cap', 200],
    ['fetch_failed', 500],
    ['store_failed', 500],
  ] as const)('%s → %i (500 only when the row was not stored, so Resend retries)', async (status, code) => {
    receiveMock.mockResolvedValue({ status });
    expect((await call()).status).toBe(code);
  });
});
