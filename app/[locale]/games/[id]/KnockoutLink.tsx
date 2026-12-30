import { getTranslations } from 'next-intl/server';
import { ChevronRightIcon } from '@/components/icons';
import { Card } from '@/components/ui/Card';
import { SmartLink } from '@/components/ui/SmartLink';
import { isKnockoutBall } from '@/lib/games/miniCup';
import { getServerClient } from '@/lib/supabase/server';

/**
 * From a ball to the whole knockout it is in (#3199). Read as the reader, so somebody who
 * may not see the knockout has no link either. `null` for every other round, without asking.
 */
export async function KnockoutLink({ gameId, modeConfig }: { gameId: string; modeConfig: unknown }) {
  if (!isKnockoutBall(modeConfig)) return null;
  const supabase = await getServerClient();
  const { data, error } = await supabase
    .from('knockout_balls')
    .select('knockout_id')
    .eq('game_id', gameId)
    .maybeSingle();
  // The page is about the ball. It stands without the link.
  if (error) console.error('[KnockoutLink]', error);
  if (!data) return null;
  const t = await getTranslations('knockoutPage');
  return (
    <SmartLink href={`/sluttspill/${data.knockout_id}`} className="block" data-testid="open-knockout">
      <Card className="flex min-h-[44px] items-center justify-between transition-colors hover:border-primary/30">
        <span className="text-base font-medium text-text">{t('seeAll')}</span>
        <ChevronRightIcon className="shrink-0 text-muted" />
      </Card>
    </SmartLink>
  );
}
