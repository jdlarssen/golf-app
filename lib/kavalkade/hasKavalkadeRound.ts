import 'server-only';

/**
 * Har spilleren noe å se i Kavalkaden? (#2131, K5)
 *
 * Teaseren og lenken på forsiden vises bare for dem som har minst én ferdig
 * runde i året — en spiller uten runder ville fått en teaser som ledet til en
 * tom kortstokk.
 *
 * Spørringen er den samme avgrensningen som `loadKavalkadeInput` bruker for
 * spillerens egne runder — ferdig, ikke trukket, ikke avledet, avsluttet
 * innenfor året fram til frysegrensen — bare uten radene. Vinduet kommer fra
 * `windowStart` der, så nyttårs-slingringen har fortsatt ett hjem.
 *
 * Leses med sesjons-klienten: RLS gir spilleren bare hens egne `game_players`,
 * som er nøyaktig det vi spør om. Feiler lesingen, svarer vi `false` — en
 * teaser er ikke verdt en feilside på forsiden.
 *
 * #3043: varselet «Kavalkaden er klar» går til de samme spillerne, alle på én
 * gang (`listKavalkadePlayerIds`, med service-rollen). Begge leser gjennom
 * `kavalkadeRounds` og `countsInYear`, så regelen har ett hjem (felle 4).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { effectiveYear } from '@/lib/stats/effectiveDate';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import { windowStart } from './loadKavalkadeInput';
import { KAVALKADE_CUTOFF, KAVALKADE_YEAR } from './release';

type KavalkadeRoundRow = {
  user_id: string;
  games: { scheduled_tee_off_at: string | null; ended_at: string | null };
};

/** Spillernes ferdige runder i lesevinduet for `year`: ett hjem for filtrene. */
function kavalkadeRounds(supabase: SupabaseClient<Database>, year: number) {
  return supabase
    .from('game_players')
    .select('user_id, games!inner(scheduled_tee_off_at, ended_at)')
    .is('withdrawn_at', null)
    .eq('games.status', 'finished')
    .is('games.source_game_id', null)
    .gte('games.ended_at', windowStart(year).toISOString())
    .lt('games.ended_at', KAVALKADE_CUTOFF.toISOString());
}

/**
 * Slingringsmonnet rundt nyttår henter med runder som kan høre til
 * nabo-året; `effectiveYear` avgjør hvilket år runden faktisk teller i,
 * akkurat som i fakta-byggeren.
 */
function countsInYear(row: KavalkadeRoundRow, year: number): boolean {
  return effectiveYear(row.games) === year;
}

export async function hasFinishedRoundInKavalkadeYear(
  supabase: SupabaseClient<Database>,
  userId: string,
  year: number = KAVALKADE_YEAR,
): Promise<boolean> {
  const { data, error } = await kavalkadeRounds(supabase, year)
    .eq('user_id', userId)
    .returns<KavalkadeRoundRow[]>();

  if (error) {
    console.error('[kavalkade] kunne ikke telle årets runder', error);
    return false;
  }

  return (data ?? []).some((row) => countsInYear(row, year));
}

/**
 * #3043: alle spillerne som har en Kavalkade i `year`, hver én gang, med
 * service-rollen. Leser alle sidene (`selectAllRows`). Kaster når lesingen
 * feiler: et varsel til «ingen» er verre enn et nytt forsøk om et kvarter.
 * Gjester og slettede kontoer er med her; varseljobben tar dem ut.
 */
export async function listKavalkadePlayerIds(
  admin: SupabaseClient<Database>,
  year: number = KAVALKADE_YEAR,
): Promise<string[]> {
  const rows = await selectAllRows(
    (from, to) =>
      kavalkadeRounds(admin, year)
        .order('game_id')
        .order('user_id')
        .range(from, to)
        .returns<KavalkadeRoundRow[]>(),
    'kavalkade players',
  );
  return [...new Set(rows.filter((row) => countsInYear(row, year)).map((row) => row.user_id))];
}
