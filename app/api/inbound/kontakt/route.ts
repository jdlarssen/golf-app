import { NextResponse, type NextRequest } from 'next/server';
import { Resend } from 'resend';
import { receiveContactMessage } from '@/lib/contact/receiveContactMessage';

// «Kontakt oss» inbound — #3074 PR 3.
//
// Resend receives the e-mail to CONTACT_EMAIL (forwarded by the domain host)
// and calls this route with a signed `email.received` webhook. The webhook
// only carries metadata; receiveContactMessage fetches the text, stores one
// private row, and alerts the admins without any content.
//
// The route never answers the sender and never logs the sender, the name,
// the subject or the text: only the email_id and an outcome.
//
// Auth is the Svix signature over the RAW body (resend.com/docs/webhooks/
// verify-webhooks-requests), checked with RESEND_INBOUND_WEBHOOK_SECRET.
// proxy.ts does not run for api/, so this check is the only gate.
//
//   no secret, a malformed secret or no API key → 503, nothing stored
//   bad or missing signature → 401, nothing stored
//   another event type       → 200, nothing done
//   stored, duplicate, over the daily cap → 200
//   fetch or store failed    → 500, so Resend sends the webhook again
//
// The key that fetches the e-mail: RESEND_INBOUND_API_KEY when set, else
// RESEND_API_KEY. Resend documents «sending_access» as «Can only send emails»
// and does not say which right GET /emails/receiving/{id} needs, so it most
// likely takes a full-access key. Fase 4 tries the narrowest that works.

export const maxDuration = 30;

const LOG_PREFIX = '[inbound/kontakt]';

// A Svix signing secret: «whsec_» and base64. Anything else makes every
// verify throw, which would read as «bad signature» in the log.
const SECRET_SHAPE = /^(whsec_)?[A-Za-z0-9+/]+={0,2}$/;

export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_INBOUND_WEBHOOK_SECRET;
  const apiKey = process.env.RESEND_INBOUND_API_KEY || process.env.RESEND_API_KEY;
  if (!secret || !apiKey) {
    console.error(LOG_PREFIX, 'not configured', { secret: !!secret, apiKey: !!apiKey });
    return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  }
  if (!SECRET_SHAPE.test(secret)) {
    console.error(LOG_PREFIX, 'malformed webhook secret');
    return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  }

  const id = request.headers.get('svix-id');
  const timestamp = request.headers.get('svix-timestamp');
  const signature = request.headers.get('svix-signature');
  if (!id || !timestamp || !signature) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const payload = await request.text();
  const resend = new Resend(apiKey);
  let event: ReturnType<Resend['webhooks']['verify']>;
  try {
    event = resend.webhooks.verify({ payload, headers: { id, timestamp, signature }, webhookSecret: secret });
  } catch {
    console.error(LOG_PREFIX, 'bad signature', { svixId: id });
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  if (event.type !== 'email.received') {
    return NextResponse.json({ ok: true, ignored: event.type });
  }
  const emailId = event.data?.email_id;
  if (typeof emailId !== 'string' || !emailId) {
    console.error(LOG_PREFIX, 'email.received without email_id', { svixId: id });
    return NextResponse.json({ ok: true, ignored: 'no_email_id' });
  }

  const result = await receiveContactMessage(emailId, { receiving: resend.emails.receiving });
  console.info(LOG_PREFIX, 'done', { emailId, status: result.status, alert: 'alert' in result ? result.alert : null });
  if (result.status === 'fetch_failed' || result.status === 'store_failed') {
    return NextResponse.json({ ok: false, status: result.status }, { status: 500 });
  }
  return NextResponse.json({ ok: true, status: result.status });
}
