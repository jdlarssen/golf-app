'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from '@/i18n/navigation';
import { claimSurveyOpeningAction } from './liga/[id]/sporreskjema/actions';

/**
 * Asks once for the right to open the questionnaire, and goes there while the
 * home page is showing. `push`, so «Back» leads home. There is only one opening:
 * a page the player cannot see does not ask, and a yes that comes while they are
 * on another page is kept until the home page shows again, as in the app.
 */
export function SurveyOpener({ leagueId }: { leagueId: string }) {
  const router = useRouter();
  const asked = useRef(false);
  const showing = useRef(false);
  const waiting = useRef(false);

  useEffect(() => {
    // React may run this twice in development: the second run asks nothing, and
    // the first one's answer still counts.
    showing.current = true;
    const seen = () => showing.current && document.visibilityState === 'visible';
    const open = () => {
      if (!waiting.current || !seen()) return;
      waiting.current = false;
      router.push(`/liga/${leagueId}/sporreskjema?apnet=1`);
    };
    const show = () => {
      open();
      if (asked.current || !seen()) return;
      asked.current = true;
      claimSurveyOpeningAction(leagueId).then(
        (yes) => {
          waiting.current = yes;
          open();
        },
        () => {},
      );
    };
    show();
    document.addEventListener('visibilitychange', show);
    return () => {
      showing.current = false;
      document.removeEventListener('visibilitychange', show);
    };
  }, [leagueId, router]);

  return null;
}
