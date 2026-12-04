import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Webhook } from 'svix';

// #3074 (acceptance 2): the route with Resend's real webhooks.verify and a
// real Svix signature, so the header names and the raw body stay right.
// route.test.ts mocks verify; this file does not. Nothing here reaches
// Resend: receiveContactMessage is mocked.

const { receiveMock } = vi.hoisted(() => ({ receiveMock: vi.fn() }));
vi.mock('@/lib/contact/receiveContactMessage', () => ({
  receiveContactMessage: (...a: unknown[]) => receiveMock(...a),
}));

import { POST } from './route';

const SECRET = `whsec_${Buffer.from('e2e-3074-test-secret-32-bytes!!!').toString('base64')}`;
const PAYLOAD = JSON.stringify({
  type: 'email.received',
  created_at: '2026-12-04T10:00:00.000Z',
  data: { email_id: 'email-signed', to: [] },
});

function signed(body: string, signWith = body) {
  const id = 'msg_signed';
  const at = new Date();
  return {
    'svix-id': id,
    'svix-timestamp': String(Math.floor(at.getTime() / 1000)),
    'svix-signature': new Webhook(SECRET).sign(id, at, signWith),
  };
}

function call(headers: Record<string, string>, body = PAYLOAD) {
  return POST(new NextRequest('https://tornygolf.no/api/inbound/kontakt', { method: 'POST', headers, body }));
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.RESEND_INBOUND_WEBHOOK_SECRET = SECRET;
  process.env.RESEND_API_KEY = 're_test';
  receiveMock.mockResolvedValue({ status: 'stored', id: 'row-1', alert: 'issue' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('POST /api/inbound/kontakt with a real Svix signature', () => {
  it('accepts a body signed with the secret and hands the email_id on', async () => {
    const res = await call(signed(PAYLOAD));
    expect(res.status).toBe(200);
    expect(receiveMock).toHaveBeenCalledWith('email-signed', expect.anything());
  });

  it('refuses a body that differs from the one signed: 401, nothing stored', async () => {
    const tampered = PAYLOAD.replace('email-signed', 'email-other');
    expect((await call(signed(PAYLOAD), tampered)).status).toBe(401);
    expect(receiveMock).not.toHaveBeenCalled();
  });

  it('refuses a signature made with another secret: 401', async () => {
    const other = `whsec_${Buffer.from('another-secret-another-secret!!!').toString('base64')}`;
    const at = new Date();
    const headers = {
      'svix-id': 'msg_other',
      'svix-timestamp': String(Math.floor(at.getTime() / 1000)),
      'svix-signature': new Webhook(other).sign('msg_other', at, PAYLOAD),
    };
    expect((await call(headers)).status).toBe(401);
    expect(receiveMock).not.toHaveBeenCalled();
  });
});
