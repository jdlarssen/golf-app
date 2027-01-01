'use client';

/**
 * #3199: what stands in the «E-post» field on step 4, but is not added. The
 * wizard owns it, so it survives a step back, and «Neste» can add the address
 * or stop the step. The rule is `settleTypedInviteEmail`, shared with the app
 * (`native/app/src/components/create/useTypedInviteEmail.ts`).
 */

import { useRef, useState } from 'react';
import { settleTypedInviteEmail } from '@/lib/games/inviteEmail';

export function useTypedInviteEmail({
  added,
  room,
  onAdd,
}: {
  added: readonly string[];
  /** `inviteEmailRoom(...)`: how many addresses the format has room for. */
  room: number;
  onAdd: (email: string) => void;
}) {
  const [value, setValue] = useState('');
  const [stopped, setStopped] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const verdict = settleTypedInviteEmail(value, { added, room });

  function change(next: string) {
    setValue(next);
    if (next.trim() === '') setStopped(false);
  }

  return {
    value,
    change,
    inputRef,
    canAdd: verdict.kind === 'add',
    /** Why the step stopped. Gone once the field is corrected or empty. */
    reason: stopped && verdict.kind === 'blocked' ? verdict.reason : null,
    /** Before the organiser moves on: `false` means the step stops. */
    settle(): boolean {
      if (verdict.kind === 'blocked') {
        setStopped(true);
        // With a long list the field is far off the screen, and the tray
        // covers the bottom of it: the middle is clear.
        inputRef.current?.focus({ preventScroll: true });
        inputRef.current?.scrollIntoView?.({ block: 'center' });
        return false;
      }
      if (verdict.kind === 'add') onAdd(verdict.email);
      change('');
      return true;
    },
    clear: () => change(''),
  };
}

export type TypedEmailField = ReturnType<typeof useTypedInviteEmail>;
