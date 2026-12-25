import { useTranslations } from 'next-intl';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';

/**
 * The board of a format the website has no board for (#3199): it says so,
 * instead of drawing the round as another format. The app has the same answer
 * (`UNKNOWN_FORMAT_RESULT_MESSAGE`).
 */
export function UnknownFormatView({ gameName, backHref }: { gameName: string; backHref: string }) {
  const t = useTranslations('leaderboard.common');
  return (
    <AppShell>
      <TopBar backHref={backHref} backLabel={t('back')} kicker={gameName} />
      <p data-testid="unknown-format-view" className="px-6 pt-12 text-center font-sans text-sm text-muted">
        {t('unknownFormat')}
      </p>
    </AppShell>
  );
}
