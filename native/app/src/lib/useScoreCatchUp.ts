// #2228: slagene hentes inn igjen der spilleren ser dem. Ett hjem for det fem
// skjermer før hadde hver sin kopi av (hull-siden, tavla, spill-hjem,
// godkjenningen og scorekortet).
//
// Seeden kjører ved fokus (som også dekker åpningen), når appen kommer i
// forgrunnen og når nettet er tilbake (`useOnResume`), som webbens `catchUp` på
// focus og online (#1980). Overlever realtime-sokkelen bakgrunnen, blir det
// ingen resubscribe, og det makkeren førte i mellomtiden kommer aldri som en
// hendelse. Uten seeden ved forgrunn ble hullene hans stående tomme.
//
// Egen fil, så `useGameData.ts` ikke drar inn `data/realtime` og
// `data/seedScores`.
import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { subscribeGameScores, subscribeGameTeeShots } from '../data/realtime';
import { seedGameScores, seedGameTeeShots } from '../data/seedScores';
import { useOnResume } from './useOnResume';

/**
 * @param reload leser den lokale basen på nytt (`useLocalScores`).
 * @param opts.live abonner også på spillets realtime-kanal: hver merge leser
 *   basen på nytt, og en kanal som er tilbake etter et brudd seeder (#2093).
 *   Én kanal per spill, i en vanlig effekt og ikke per fokus (#1366).
 * @param opts.reloadTeeShots #2580: spillet har «Hvem sitt utslag». Utslagene
 *   hentes da på de samme tidspunktene som slagene (`seedGameTeeShots`), og med
 *   `live` abonnerer hooken også på `subscribeGameTeeShots`; etterpå leses de
 *   lokale utslagene på nytt med denne (`useTeamTeeShots().reload`). Uten den
 *   spørres det aldri etter utslag.
 * @returns `seedFailed`: siste henting feilet (typisk uten nett). Tavla sier
 *   det med en linje, så et resultat fra bare telefonens slag ikke ser ferdig ut.
 *   `fresh` (#3209): siste henting lyktes, og de lokale slagene er lest på nytt
 *   etterpå. Bare da kan en skjerm si hvilke hull som mangler score.
 */
export function useScoreCatchUp(
  gameId: string,
  reload: () => Promise<void>,
  opts: { live?: boolean; reloadTeeShots?: () => Promise<void> } = {},
): { seedFailed: boolean; fresh: boolean } {
  const live = opts.live ?? false;
  const reloadTeeShots = opts.reloadTeeShots;
  const [seedFailed, setSeedFailed] = useState(false);
  const [fresh, setFresh] = useState(false);

  // Kjeden avviser aldri: en feilet henting lar de lokale radene stå, og
  // basen leses uansett.
  const seed = useCallback(() => {
    void Promise.all([seedGameScores(gameId), reloadTeeShots ? seedGameTeeShots(gameId) : null])
      .then(
        () => true,
        () => false,
      )
      .then(async (ok) => {
        setSeedFailed(!ok);
        if (!ok) setFresh(false);
        await Promise.all([reload(), reloadTeeShots?.()]);
        if (ok) setFresh(true);
      })
      .catch((err: unknown) => {
        console.error('[useScoreCatchUp] reload', err);
      });
  }, [gameId, reload, reloadTeeShots]);

  // Kanalen først, så seeden, i samme rekkefølge som før: en rad som lander
  // mens seeden går, kommer da som en merge.
  useEffect(() => {
    if (!live) return;
    return subscribeGameScores(gameId, {
      onMerge: () => {
        void reload();
      },
      onResubscribed: seed,
    });
  }, [gameId, reload, seed, live]);

  // #2580: utslagskanalen, bare for spill med innstillingen.
  useEffect(() => {
    if (!live || !reloadTeeShots) return;
    return subscribeGameTeeShots(gameId, {
      onMerge: () => {
        void reloadTeeShots();
      },
      onResubscribed: seed,
    });
  }, [gameId, reloadTeeShots, seed, live]);

  useFocusEffect(seed);
  useOnResume(seed);

  return { seedFailed, fresh };
}
