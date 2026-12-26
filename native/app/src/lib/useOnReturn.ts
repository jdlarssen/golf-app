// Spilleren kom tilbake til skjermen: den fikk fokus, eller appen våknet mens den sto
// åpen. En skjerm blir liggende levende under det som åpnes oppå den, så uten dette
// viser den, og lagrer, det som gjaldt da den ble laget.
import { useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useOnResume } from './useOnResume';

/** `load` må være stabil (`useCallback`). Den lar det som står, stå når hentingen feiler. */
export function useOnReturn(load: () => unknown): void {
  useOnResume(load);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
}
