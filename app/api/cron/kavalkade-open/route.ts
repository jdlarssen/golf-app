import { NextResponse, type NextRequest } from 'next/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { requireCronAuth } from '@/lib/cron/auth';
import { KAVALKADE_YEAR, isKavalkadeNoticeDue } from '@/lib/kavalkade/release';
import { runKavalkadeOpenNotices } from '@/lib/notifications/kavalkadeOpenNotice';

// «Kavalkaden er klar» — #3043 Del 4.
//
// The morning Kavalkaden opens, every player with a Kavalkade to open hears it
// once, with a link straight in. Who, the once-per-player rule and the mail
// live in `runKavalkadeOpenNotices`; when it is due in `isKavalkadeNoticeDue`
// (`lib/kavalkade/release.ts`: from the opening and 48 hours on). The route
// is only the orchestration.
//
// Called by pg_cron + pg_net (migration 0261) every 15 minutes from 09:00 to
// 11:45 Oslo time on 24 December. Not a Vercel cron: Hobby gives one run a day
// (same reason as start-scheduled-games, #502). POST because pg_net can only
// POST.
//
// The answer is logged as well: the orchestrator reads `sent`, `skipped`,
// `mailed` and `failed` in the Vercel logs on the day (#3043 B4b), and pg_net
// keeps the response for 6 hours only.

export const maxDuration = 60;

const LOG_PREFIX = 'kavalkadeOpen';

export async function POST(request: NextRequest) {
  const denied = requireCronAuth(request, LOG_PREFIX);
  if (denied) return denied;

  if (!isKavalkadeNoticeDue(new Date())) {
    return NextResponse.json({ ok: true, due: false, sent: 0, skipped: 0, mailed: 0, failed: 0 });
  }

  // Service-role: the sweep reads every player's rounds and writes their varsler.
  const admin = getAdminClient();
  try {
    const result = await runKavalkadeOpenNotices(admin, KAVALKADE_YEAR);
    console.info(`[${LOG_PREFIX}] run done`, result);
    return NextResponse.json({ ok: true, due: true, ...result });
  } catch (err) {
    console.error(`[${LOG_PREFIX}] run failed`, err);
    return NextResponse.json({ ok: false, error: 'kavalkade open run failed' }, { status: 500 });
  }
}
