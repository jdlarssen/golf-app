'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from '@/i18n/navigation';
import { claimSurveyOpeningAction } from './liga/[id]/sporreskjema/actions';

/**
 * Asks once for the right to open the questionnaire, and goes there if the
 * home page is still showing. `push`, so «Back» leads home. A tab the player
 * cannot see waits until they can: there is only one opening.
 */
export function SurveyOpener({ leagueId }: { leagueId: string }) {
  const router = useRouter();
  const asked = useRef(false);
  const showing = useRef(false);

  useEffect(() => {
    // React may run this twice in development: the second run asks nothing, and
    // the first one's answer still counts.
    showing.current = true;
    const ask = () => {
      if (asked.current || document.visibilityState !== 'visible') return;
      asked.current = true;
      claimSurveyOpeningAction(leagueId).then(
        (open) => {
          if (open && showing.current) router.push(`/liga/${leagueId}/sporreskjema?apnet=1`);
        },
        () => {},
      );
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      showing.current = false;
      document.removeEventListener('visibilitychange', ask);
    };
  }, [leagueId, router]);

  return null;
}
