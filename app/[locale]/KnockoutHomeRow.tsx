import { getLocale, getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { ChevronRightIcon } from '@/components/icons';
import { Card } from '@/components/ui/Card';
import { SmartLink } from '@/components/ui/SmartLink';
import { knockoutHomeRow } from '@/lib/knockout/homeRow';
import { knockoutWhen } from '@/lib/knockout/knockoutWhen';
import type { MyKnockout } from '@/lib/knockout/wire';
import { spokenText, type MiniCupT } from '@/lib/leaderboard/miniCupText';

/**
 * A knockout for eight or sixteen on the home page (#3199): who you meet, or the place you
 * ended on. The organiser reads what is next, and that it is done in the app.
 */
export async function KnockoutHomeRow({ knockout }: { knockout: MyKnockout }) {
  const [t, tMatch, tCommon, locale] = await Promise.all([
    getTranslations('knockoutPage'),
    getTranslations('miniCup'),
    getTranslations('leaderboard.common'),
    getLocale() as Promise<AppLocale>,
  ]);
  const { title, sub } = knockoutHomeRow(knockout, {
    // The shared texts pick their key at runtime, so next-intl's typed `t` is widened here.
    t: ((key, values) => tMatch(key as Parameters<typeof tMatch>[0], values)) as MiniCupT,
    when: knockoutWhen(locale),
    unknownPlayer: tCommon('unknownPlayer'),
    elsewhere: { setUpRound2: t('rowSetUp'), decide: t('rowDecide') },
  });
  return (
    <SmartLink href={`/sluttspill/${knockout.id}`} className="block rounded-2xl" data-testid={`home-knockout-${knockout.id}`}>
      <Card className="flex min-h-[44px] items-center justify-between gap-3 p-5 transition-colors hover:border-primary/30">
        <span className="min-w-0 flex-1">
          {/* The whole sentence, on two lines when it needs them: the end says which match. */}
          <span className="block text-balance break-words font-serif text-lg font-medium tracking-tight text-text">{title}</span>
          <span aria-label={spokenText(sub)} className="mt-1 block text-pretty break-words text-xs tabular-nums text-muted">
            {sub}
          </span>
        </span>
        <ChevronRightIcon className="shrink-0 text-muted" />
      </Card>
    </SmartLink>
  );
}
