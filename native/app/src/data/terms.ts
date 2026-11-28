// native/app/src/data/terms.ts
// #3019: svaret på vilkårene (Googles krav om vilkår før innhold, Apple 1.2).
// Raden står i `terms_acceptances` (0259), som bare du kan lese og skrive
// («select own» / «insert own»). Versjonen er nettets (`lib/legal/terms.ts`):
// hever den seg, spør appen én gang til.
import { TERMS_VERSION } from '../../../../lib/legal/terms';
import { supabase } from '../supabase';

export { TERMS_VERSION };

/** Raden finnes alt: denne versjonen er godtatt før. */
const UNIQUE_VIOLATION_CODE = '23505';

/** Har du godtatt denne versjonen? Kaster ved lesefeil, så porten aldri gjetter. */
export async function fetchTermsAccepted(userId: string, version = TERMS_VERSION): Promise<boolean> {
  const { data, error } = await supabase
    .from('terms_acceptances')
    .select('user_id')
    .eq('user_id', userId)
    .eq('version', version)
    .maybeSingle();
  if (error) throw new Error(`[terms] lesingen feilet: ${error.message}`);
  return data !== null;
}

export type AcceptTermsResult = { ok: true } | { ok: false };

/**
 * Lagre ja-et. Raden leses tilbake (felle 2). Finnes raden fra før, er ja-et
 * allerede lagret. Kaster aldri.
 */
export async function acceptTerms(userId: string, version = TERMS_VERSION): Promise<AcceptTermsResult> {
  try {
    const { data, error } = await supabase
      .from('terms_acceptances')
      .insert({ user_id: userId, version })
      .select('user_id');
    if (error?.code === UNIQUE_VIOLATION_CODE) return { ok: true };
    if (error || !data || data.length === 0) {
      console.error('[terms] ja-et ble ikke lagret', error?.code ?? 'null rader');
      return { ok: false };
    }
    return { ok: true };
  } catch (err) {
    console.error('[terms] ja-et ble ikke lagret', err);
    return { ok: false };
  }
}
