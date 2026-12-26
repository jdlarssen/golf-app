import type { JSX, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { LeaderboardBackLink } from '@/components/ui/LeaderboardBackLink';
import { ShareResultButton } from './ShareResultButton';

/**
 * The green top of a finished round that is played for places among four
 * (#3199, #3209): who won, in the headline, and «Del resultat».
 */
export function ResultBand({
  testId,
  gameName,
  courseName,
  holeCount,
  backHref,
  inTabs,
  pill,
  headline,
  children,
}: {
  testId: string;
  gameName: string;
  courseName: string | null;
  holeCount: number;
  backHref: string;
  /** Inside the side tournament's tabs, which own the page and the way back. */
  inTabs: boolean;
  /** In place of «Sluttresultat · 18 hull», when more is to be played. */
  pill?: string;
  headline: ReactNode;
  /** The line under the headline. */
  children?: ReactNode;
}): JSX.Element {
  const tShare = useTranslations('leaderboard.shareCard');
  const tCommon = useTranslations('leaderboard.common');
  return (
    <div
      data-testid={testId}
      className={`bg-surface-strong px-5 pb-7 text-on-strong ${inTabs ? 'rounded-t-2xl pt-4' : 'pt-2'}`}
    >
      <div className="flex min-h-[52px] items-center justify-between gap-3">
        {inTabs ? <span /> : (
          <LeaderboardBackLink href={backHref} label={tCommon('backAriaLabel')} tone="onStrong" />
        )}
        <span className="inline-flex min-h-[26px] items-center rounded-full border border-on-strong/35 px-2.5 py-1 text-xs font-semibold tabular-nums">
          {pill ?? `${tShare('finalResult')} · ${tShare('holes', { n: holeCount })}`}
        </span>
      </div>
      <p className="truncate text-xs font-semibold text-accent-on-strong">
        {[gameName, courseName].filter(Boolean).join(' · ')}
      </p>
      <h1 className="mt-1.5 break-words font-serif text-[min(2.25rem,14vw)]/[1.11] font-medium">{headline}</h1>
      {children}
      <ShareResultButton onStrong />
    </div>
  );
}
