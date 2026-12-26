import { useTranslations } from 'next-intl';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';

/**
 * The board of a format the website has no board for (#3199): it says so,
 * instead of drawing the round as another format. The app has the same answer
 * (`UNKNOWN_FORMAT_RESULT_MESSAGE`).
 */
export function UnknownFormatView({
  gameName,
  backHref,
  setupOnly = false,
  canEnterStrokes = false,
}: {
  gameName: string;
  backHref: string;
  /** The website knows the format, but not how this round is set up (a minicup, #3199, or Byttelag, #3209). */
  setupOnly?: boolean;
  /** The round is on, and strokes are entered as usual. */
  canEnterStrokes?: boolean;
}) {
  const t = useTranslations('leaderboard.common');
  const tCup = useTranslations('miniCup');
  const setupText = `${tCup('unknownSetupWeb')}.${canEnterStrokes ? ` ${tCup('unknownSetupBody')}` : ''}`;
  return (
    <AppShell>
      <TopBar backHref={backHref} backLabel={t('back')} kicker={gameName} />
      <p data-testid="unknown-format-view" className="px-6 pt-12 text-center font-sans text-sm text-muted">
        {setupOnly ? setupText : t('unknownFormat')}
      </p>
    </AppShell>
  );
}
