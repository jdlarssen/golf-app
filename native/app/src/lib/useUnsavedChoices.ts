// native/app/src/lib/useUnsavedChoices.ts
// Valgene på et hull som ikke ble lagret (`lib/choices/unsavedChoices.ts`).
import { useSyncExternalStore } from 'react';
import {
  getUnsavedChoices,
  subscribeUnsavedChoices,
  type UnsavedChoice,
} from '../../../../lib/choices/unsavedChoices';

export function useUnsavedChoices(): readonly UnsavedChoice[] {
  return useSyncExternalStore(subscribeUnsavedChoices, getUnsavedChoices);
}
