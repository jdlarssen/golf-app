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
  const reached = scope === 'local' || (await supabase.auth.getUser()).data.user !== null;
  const { error } = reached ? await supabase.auth.signOut({ scope }) : { error: 'no session' };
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
