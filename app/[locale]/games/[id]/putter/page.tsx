import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { leaderboardHref } from '@/lib/leaderboard/navContext';

type Params = Promise<{ id: string }>;

/**
 * The old post-round putt back-fill (#1290 del B). Putts are hidden since the
 * owner chose «Skjul» on 2026-12-01 (#3042 funn 1), so an old link from the
 * browser history lands on the leaderboard. It reads nothing: the leaderboard
 * owns access to the game.
 */
export default async function PutterPage({ params }: { params: Params }) {
  const { id } = await params;
  const locale = await getLocale();
  redirect({ href: leaderboardHref({ gameId: id }), locale });
}
