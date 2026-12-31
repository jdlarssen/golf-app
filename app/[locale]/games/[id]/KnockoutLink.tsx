import { getTranslations } from 'next-intl/server';
import { ChevronRightIcon } from '@/components/icons';
import { Card } from '@/components/ui/Card';
import { SmartLink } from '@/components/ui/SmartLink';
import { isKnockoutBall } from '@/lib/games/miniCup';
import { knockoutOfBall } from './knockoutOfBall';

/**
 * From a ball to the whole knockout it is in (#3199). Read as the reader, so somebody who
 * may not see the knockout has no link either. `null` for every other round, without asking.
 */
export async function KnockoutLink({ gameId, modeConfig }: { gameId: string; modeConfig: unknown }) {
  if (!isKnockoutBall(modeConfig)) return null;
  const knockoutId = await knockoutOfBall(gameId);
  if (!knockoutId) return null;
  const t = await getTranslations('knockoutPage');
  return (
    <SmartLink href={`/sluttspill/${knockoutId}`} className="block" data-testid="open-knockout">
      <Card className="flex min-h-[44px] items-center justify-between transition-colors hover:border-primary/30">
        <span className="text-base font-medium text-text">{t('seeAll')}</span>
        <ChevronRightIcon className="shrink-0 text-muted" />
      </Card>
    </SmartLink>
  );
}
