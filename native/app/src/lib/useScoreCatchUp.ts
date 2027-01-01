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
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { subscribeGameScores, subscribeGameTeeShots } from '../data/realtime';
import { seedGameScores, seedGameTeeShots } from '../data/seedScores';
import { GAME_BUNDLE_TIMEOUT_MS } from './useGameData';
import { useOnResume } from './useOnResume';

export type ScoresState = 'waiting' | 'failed' | 'fetched';

/**
 * @param gameId `null` henter ingenting: spillet finnes ikke (ennå).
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
 *   `scoresState`: om slagene er hentet siden skjermen ble åpnet. Til da kan et
 *   tomt hull være ført på en annen telefon. Taket er som for spillhentingen, og et
 *   svar etter taket gjelder likevel. Er de hentet én gang, endrer ikke en senere
 *   feil det. Utslagene teller ikke med.
 *   `retry`: hent på nytt, med nytt tak.
 */
export function useScoreCatchUp(
  gameId: string | null,
  reload: () => Promise<unknown>,
  opts: { live?: boolean; reloadTeeShots?: () => Promise<void> } = {},
): { seedFailed: boolean; scoresState: ScoresState; retry: () => void } {
  const live = opts.live ?? false;
  const reloadTeeShots = opts.reloadTeeShots;
  const [seedFailed, setSeedFailed] = useState(false);
  // Per spill: et sent svar for forrige spill rører ikke det nye.
  const [states, setStates] = useState<Readonly<Record<string, ScoresState>>>({});
  const mark = useCallback(
    (state: ScoresState) =>
      gameId !== null &&
      setStates((all) => (all[gameId] === 'fetched' || all[gameId] === state ? all : { ...all, [gameId]: state })),
    [gameId],
  );
  const [retries, setRetries] = useState(0);
  useEffect(() => {
    if (gameId === null) return;
    const timer = setTimeout(() => mark('failed'), GAME_BUNDLE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [gameId, mark, retries]);
  // Bare det nyeste forsøket kan si at hentingen feilet.
  const attempt = useRef(0);

  // Kjedene avviser aldri: en feilet henting lar de lokale radene stå, og
  // basen leses uansett.
  const seed = useCallback(() => {
    if (gameId === null) return;
    const thisAttempt = ++attempt.current;
    const settled = (fetching: Promise<unknown>) => fetching.then(() => true, () => false);
    const read = (reading: Promise<unknown> | undefined) =>
      Promise.resolve(reading).then(
        (ok) => ok !== false,
        (err: unknown) => {
          console.error('[useScoreCatchUp] reload', err);
          return false;
        },
      );
    const scores = settled(seedGameScores(gameId));
    const teeShots = reloadTeeShots ? settled(seedGameTeeShots(gameId)) : Promise.resolve(true);
    void Promise.all([scores, teeShots]).then((answers) => setSeedFailed(answers.includes(false)));
    void teeShots.then(() => read(reloadTeeShots?.()));
    void scores.then(async (fetched) => {
      const shown = await read(reload());
      if (fetched && shown) mark('fetched');
      else if (thisAttempt === attempt.current) mark('failed');
    });
  }, [gameId, reload, reloadTeeShots, mark]);

  const retry = useCallback(() => {
    mark('waiting');
    setRetries((n) => n + 1);
    seed();
  }, [mark, seed]);

  // Kanalen først, så seeden, i samme rekkefølge som før: en rad som lander
  // mens seeden går, kommer da som en merge.
  useEffect(() => {
    if (!live || gameId === null) return;
    return subscribeGameScores(gameId, {
      onMerge: () => {
        void reload();
      },
      onResubscribed: seed,
    });
  }, [gameId, reload, seed, live]);

  // #2580: utslagskanalen, bare for spill med innstillingen.
  useEffect(() => {
    if (!live || !reloadTeeShots || gameId === null) return;
    return subscribeGameTeeShots(gameId, {
      onMerge: () => {
        void reloadTeeShots();
      },
      onResubscribed: seed,
    });
  }, [gameId, reloadTeeShots, seed, live]);

  useFocusEffect(seed);
  useOnResume(seed);

  return { seedFailed, scoresState: (gameId !== null && states[gameId]) || 'waiting', retry };
}
