import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getServerClient } from '@/lib/supabase/server';

export async function POST(request: Request) {
  // This browser only, unless the player asked for every device (a lost phone).
  const form = await request.formData().catch(() => null);
  const scope = form?.get('scope') === 'global' ? 'global' : 'local';
  const supabase = await getServerClient();
  // On an error the session is still there: auth-js answers before it removes it.
  // Without a session it answers without an error, and reaches no other device.
  if (scope === 'global') {
    const { data, error: userError } = await supabase.auth.getUser();
    const status = userError?.status ?? 400;
    // 429, 5xx and no answer say nothing about the session: go on and try.
    if (!data.user && status >= 400 && status < 500 && status !== 429) {
      return NextResponse.redirect(new URL('/login?error=other_devices_kept&next=/profile', request.url), { status: 303 });
    }
  }
  const { error } = await supabase.auth.signOut({ scope });
  if (error) console.error('[logout] signOut failed', scope, error);

  // Use the request URL as the base so this works in any environment
  // (preview, prod, localhost) without hard-coding an origin.
  const failedEverywhere = error && scope === 'global';
  const res = NextResponse.redirect(
    new URL(failedEverywhere ? '/profile?logout=failed' : '/login', request.url),
    { status: 303 }, // POST -> GET on redirect
  );
  if (error && !failedEverywhere) {
    // Nobody may be left logged in on a shared computer.
    for (const { name } of (await cookies()).getAll()) {
      if (name.startsWith('sb-')) res.cookies.delete(name);
    }
  }
  return res;
}
