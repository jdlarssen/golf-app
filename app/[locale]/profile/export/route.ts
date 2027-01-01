import { NextResponse } from 'next/server';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { getServerClient } from '@/lib/supabase/server';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { buildUserExport, type ExportRead } from '@/lib/profile/exportCore';

// «Eksporter mine data» on the website. Transport only (#2332): which tables
// the file has, and how each is read, lives in `buildUserExport`, which the
// app's `/api/profile/export` uses too, so both doors give the same file.

// One fixed text for every failed read (#2333): the export either carries
// all of the user's data or nothing, and never leaks error.message.
function exportFailed(text: string, read: ExportRead | 'export', error: unknown) {
  console.error(`[profile/export] ${read} failed`, error);
  return NextResponse.json({ error: text }, { status: 500 });
}

export async function GET(_req: Request, ctx: { params: Promise<{ locale: string }> }) {
  const { locale: rawLocale } = await ctx.params;
  const locale = hasLocale(routing.locales, rawLocale) ? rawLocale : routing.defaultLocale;
  const t = await getTranslations({ locale, namespace: 'profile.data.exportErrors' });

  const userId = await getProxyVerifiedUserId();
  if (!userId) {
    return NextResponse.json({ error: t('notLoggedIn') }, { status: 401 });
  }

  try {
    const supabase = await getServerClient();
    const result = await buildUserExport(userId, supabase);
    if (!result.ok) return exportFailed(t('failed'), result.read, result.error);

    const exportDate = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const filename = `torny-data-${exportDate}.json`;

    return new Response(JSON.stringify(result.payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return exportFailed(t('failed'), 'export', error);
  }
}
