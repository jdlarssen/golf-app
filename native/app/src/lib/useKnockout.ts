// #3199: ett sluttspill fra serveren, hentet hver gang siden kommer i front. Et
// svar som feiler, lar det forrige stå, men ikke når sluttspillet er borte.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import type { KnockoutView } from '../../../../lib/knockout/view';
import { fetchKnockout, type KnockoutFailure } from '../data/knockout';
import { useLatestLoad } from './useLatestLoad';

type Loaded = { knockout: KnockoutView; canManage: boolean };

export function useKnockout(knockoutId: string): {
  loaded: Loaded | null;
  failure: KnockoutFailure | null;
  reload: () => Promise<void>;
} {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<KnockoutFailure | null>(null);
  const latest = useLatestLoad();

  const reload = useCallback(async () => {
    const token = latest.begin();
    const answer = await fetchKnockout(knockoutId);
    if (!latest.isCurrent(token)) return;
    if (answer.ok) {
      setLoaded({ knockout: answer.knockout, canManage: answer.canManage });
      setFailure(null);
      return;
    }
    if (answer.reason === 'not_found') setLoaded(null);
    setFailure(answer.reason);
  }, [knockoutId, latest]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  return { loaded, failure, reload };
}
