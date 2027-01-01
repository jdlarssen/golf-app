import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { isClubExpired } from '@/lib/clubs/clubStatus';

/**
 * True hvis brukeren er owner/admin i ≥1 ikke-utløpt klubb. Driver om
 * «Klubb-turnering»-flisen vises i veiviseren (#525): en vanlig spiller uten
 * klubb å arrangere for skal ikke se den — flisen ville bare vært en blindvei
 * (klubb-velgeren i steg 2 har ingenting å plukke). En global admin behandles
 * separat i IntentSelector, så denne dekker kun klubb-admin-stien.
 *
 * Admin-client fordi `group_members`-RLS ellers ville krevd request-scoped
 * sesjon her; vi leser kun brukerens egne rader. En utløpt klubb
 * teller ikke — en frossen klubb tilbyr ikke nye spill (samme regel som
 * klubb-velgeren i `getNewGameFormData`).
 *
 * Throws when the read fails: in the wizard «we could not read it» is not «you
 * run no club».
 */
export async function readClubAdminAnywhere(userId: string): Promise<boolean> {
  if (!userId) return false;
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('group_members')
    .select('role, groups(valid_until)')
    .eq('user_id', userId)
    .in('role', ['owner', 'admin']);
  if (error) throw error;
  return data.some((r) => r.groups !== null && !isClubExpired(r.groups.valid_until));
}

/** The same answer for a place that can do without it: `false` when the read fails. */
export async function isClubAdminAnywhere(userId: string): Promise<boolean> {
  try {
    return await readClubAdminAnywhere(userId);
  } catch (error) {
    console.error('[isClubAdminAnywhere] lookup failed', error);
    return false;
  }
}
