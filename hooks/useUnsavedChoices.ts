'use client';

import { useSyncExternalStore } from 'react';
import {
  getUnsavedChoices,
  NO_UNSAVED_CHOICES,
  subscribeUnsavedChoices,
  type UnsavedChoice,
} from '@/lib/choices/unsavedChoices';

/** The choices on a hole that were not saved, kept outside the hole's own cards. */
export function useUnsavedChoices(): readonly UnsavedChoice[] {
  return useSyncExternalStore(subscribeUnsavedChoices, getUnsavedChoices, () => NO_UNSAVED_CHOICES);
}
