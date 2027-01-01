// native/app/src/components/create/useTypedInviteEmail.ts
// #3199: det som står i e-postfeltet på spillersteget, men ikke er lagt til.
// Veiviseren eier det, så det overlever et steg tilbake, og brettets knapp kan
// legge adressen til eller stoppe. Regelen er nettets (`settleTypedInviteEmail`).
import { useRef, useState } from 'react';
import type { TextInput } from 'react-native';
import { settleTypedInviteEmail } from '../../../../../lib/games/inviteEmail';

export function useTypedInviteEmail({
  added,
  room,
  onAdd,
}: {
  added: readonly string[];
  room: number;
  onAdd: (email: string) => void;
}) {
  const [value, setValue] = useState('');
  const [stopped, setStopped] = useState(false);
  const inputRef = useRef<TextInput>(null);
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
    /** Hvorfor steget stoppet. Borte når feltet er rettet eller tomt. */
    reason: stopped && verdict.kind === 'blocked' ? verdict.reason : null,
    /** Før arrangøren går videre: `false` betyr at steget stopper. */
    settle(): boolean {
      if (verdict.kind === 'blocked') {
        setStopped(true);
        // Feltet kan stå langt utenfor skjermen når lista er lang.
        inputRef.current?.focus();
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
