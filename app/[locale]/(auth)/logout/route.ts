import { NextResponse } from 'next/server';
import { getServerClient } from '@/lib/supabase/server';

export async function POST(request: Request) {
  const supabase = await getServerClient();
  // This browser only, unless the player asked for every device (a lost phone).
  const form = await request.formData().catch(() => null);
  await supabase.auth.signOut({ scope: form?.get('scope') === 'global' ? 'global' : 'local' });

  // Use the request URL as the base so this works in any environment
  // (preview, prod, localhost) without hard-coding an origin.
  return NextResponse.redirect(new URL('/login', request.url), {
    status: 303, // POST -> GET on redirect
  });
}
