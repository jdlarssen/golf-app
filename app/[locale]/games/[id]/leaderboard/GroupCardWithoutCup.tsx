import { getTranslations } from 'next-intl/server';
import { AppShell } from '@/components/ui/AppShell';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TopBar } from '@/components/ui/TopBar';

/**
 * #3174: the scorecard of a cup group whose cup is deleted. The matches decided
 * the result and stood on the cup, so nobody is placed here; the strokes are in
 * the scorecard. The first sentence is the one the result mail has.
 */
export async function GroupCardWithoutCup({
  gameName,
  finished,
  backHref,
  scorecardHref,
}: {
  gameName: string;
  finished: boolean;
  backHref: string;
  scorecardHref: string | null;
}) {
  const t = await getTranslations('leaderboard.groupCard');
  return (
    <AppShell>
      <TopBar backHref={backHref} kicker={gameName} kickerIsPageTitle kickerOneLine />
      <Card className="mt-6 space-y-3" data-testid="group-card-without-cup">
        {finished && <p className="text-base text-text">{t('finished', { game: gameName })}</p>}
        <p className="text-base text-muted">{t('noPlacing')}</p>
        {scorecardHref && (
          <LinkButton href={scorecardHref} full>
            {t('scorecardLink')}
          </LinkButton>
        )}
      </Card>
    </AppShell>
  );
}
