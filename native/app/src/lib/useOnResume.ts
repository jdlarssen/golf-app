// #2228: «appen kom tilbake» — i forgrunnen etter en pause, med nett igjen, eller
// med innloggingen fornyet etter et brudd (#3044). Ett hjem for lytterne, så ingen skjerm limer inn sin egen kopi.
//
// Lytterne registreres bare mens skjermen har fokus og ryddes ved blur. Da
// henter bare skjermen spilleren ser på: tre skjermer i stacken gir ikke tre
// nettkall når telefonen tas opp av lomma. Fokus i seg selv er kalleren sitt
// ansvar (de fleste henter alt ved fokus); denne hooken dekker det fokus ikke
// fanger, siden en app som kommer i forgrunnen ikke gir nytt fokus.
import { useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { addSignInRenewedListener } from '../data/signInRenewal';
import { addForegroundListener, addOnlineListener } from '../data/syncTriggers';

/**
 * Kall `callback` når appen kommer i forgrunnen, når nettet er tilbake og når
 * innloggingen er fornyet etter et brudd, så lenge skjermen har fokus. `callback` bør være stabil (`useCallback`),
 * ellers registreres lytterne på nytt ved hver render.
 */
export function useOnResume(callback: () => unknown): void {
  useFocusEffect(
    useCallback(() => {
      const run = () => {
        void callback();
      };
      const removeForeground = addForegroundListener(run);
      const removeOnline = addOnlineListener(run);
      const removeRenewed = addSignInRenewedListener(run);
      return () => {
        removeForeground();
        removeOnline();
        removeRenewed();
      };
    }, [callback]),
  );
}
