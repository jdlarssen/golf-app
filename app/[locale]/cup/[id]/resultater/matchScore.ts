/**
 * Det som står til høyre på en kamp på resultatsiden (#1456), og den
 * språkløse statusen bak det (`data-status`). En ferdig kamp viser poengene.
 *
 * #3042 K9-7: en kamp som «Avslutt likevel» stoppet, står som `finished` uten
 * resultat. Den viser «Avsluttet», som på cup-siden, ikke «0–0». Regelen er
 * `cupMatchStatusKey` (via `cupMatchDecision`), ikke en ny en.
 */
import type { AppLocale } from '@/i18n/routing';
import type { CupMatchSummary } from '@/lib/cup/computeCupLeaderboard';
import { CUP_MATCH_STATUS_MESSAGE_KEY, cupMatchStatusKey } from '@/lib/cup/cupMatchStatusLabel';
import { formatPoints } from '@/lib/cup/formatPoints';

type MatchScoreKey = typeof CUP_MATCH_STATUS_MESSAGE_KEY.ended | 'public.matchInProgress' | 'public.matchDraft';

export function matchScore(
  m: Pick<CupMatchSummary, 'status' | 'allScorecardsSubmitted' | 'withdrawal' | 'result' | 'pointsTeam1' | 'pointsTeam2'>,
  t: (key: MatchScoreKey) => string,
  locale: AppLocale,
): { label: string; status: string } {
  const ended =
    cupMatchStatusKey({
      status: m.status,
      allScorecardsSubmitted: m.allScorecardsSubmitted ?? false,
      withdrawal: m.withdrawal,
      result: m.result,
    }) === 'ended';
  if (ended) return { label: t(CUP_MATCH_STATUS_MESSAGE_KEY.ended), status: 'ended' };
  if (m.status === 'finished') {
    return { label: `${formatPoints(m.pointsTeam1, locale)}–${formatPoints(m.pointsTeam2, locale)}`, status: m.status };
  }
  return { label: t(m.status === 'active' ? 'public.matchInProgress' : 'public.matchDraft'), status: m.status };
}
