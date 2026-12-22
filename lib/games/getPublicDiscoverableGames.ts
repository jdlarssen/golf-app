import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { isPubliclyViewable } from './publicSignupVisibility';
import type { DiscoverableOpenGame } from './getDiscoverableGames';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';
import type { StartType } from './startType';
import { isPastTerminDay, notPastTerminDayFilter } from './terminliste';

/**
 * Anonym «Finn turneringer»-liste (#1185). Uinnloggede skal kunne SE åpne
 * turneringer FØR login-veggen — gi verdi før du ber (flyt 2, resiprositet).
 *
 * Bruker admin-client (service role) for å bypasse games' medlemskaps-gatede
 * SELECT-policy — samme mønster som `getGameByShortId`/`getDiscoverableGames`.
 * Sikkerhetsgrensen er felt-whitelisten: KUN spill-metadata + banenavn.
 * ALDRI roster, e-post eller handicap — den anonyme lista eksponerer mindre
 * enn den offentlige plakaten (#1022), og per #1193 aldri påmeldings-navn.
 *
 * Synligheten er nøyaktig `isPubliclyViewable` (#1022): status 'scheduled',
 * registration_mode open/manual_approval, påmelding ikke stengt. Predikatet
 * er den ene autoritative regelen (ett hjem): SQL-filteret speiler den for
 * effektivitet, men hver rad gates i tillegg gjennom `isPubliclyViewable` —
 * så et framtidig drift mellom SQL og predikat aldri lekker et spill hit.
 * `status`/`signups_closed_at`/`signup_deadline` hentes kun for å kjøre predikatet og rendres
 * aldri (ikke persondata).
 *
 * #3030: en runde datert før dagens dato (Oslo) står ikke i lista — den er
 * `scheduled` etter dagen sin og dermed hengende. Runder uten starttid står.
 */
export async function getPublicDiscoverableGames(): Promise<
  DiscoverableOpenGame[]
> {
  const admin = getAdminClient();
  const now = new Date();

  const { data, error } = await admin
    .from('games')
    .select(
      'id, name, short_id, scheduled_tee_off_at, registration_mode, status, signups_closed_at, signup_deadline, game_mode, mode_config, hole_segment, hole_from, hole_to, start_type, timezone, courses(name)',
    )
    // Påmeldingsmåten ER synligheten (#357): open + manual_approval er
    // oppdagbare, invite_only er privat. Speiler isPubliclyViewable.
    .eq('status', 'scheduled')
    .in('registration_mode', ['open', 'manual_approval'])
    .is('signups_closed_at', null)
    // #3030: a round dated before today's Oslo date is stuck, not coming. The
    // filter is in the query so those rounds do not use up the 50-row window;
    // the row filter below runs the same rule.
    .or(notPastTerminDayFilter(now))
    .order('scheduled_tee_off_at', { ascending: true, nullsFirst: false })
    .limit(50)
    // #2258: format metadata for the terminliste row; only the Json/text
    // columns with a narrower app type are overridden.
    .overrideTypes<
      Array<{
        game_mode: GameMode;
        mode_config: GameModeConfig;
        hole_segment: string;
        hole_from: number;
        hole_to: number;
        start_type: StartType;
      }>
    >();

  // Audit 2026-11-20: a failed read is not «no tournaments». It throws, so
  // /finn-turneringer shows its error screen (the landing page hides the block).
  if (error) throw error;

  return (data ?? [])
    .filter((row) => !isPastTerminDay(row.scheduled_tee_off_at, now))
    .filter((row) =>
      isPubliclyViewable({
        status: row.status,
        registration_mode: row.registration_mode,
        signups_closed_at: row.signups_closed_at,
        signup_deadline: row.signup_deadline,
      }),
    )
    .map((row) => {
      const course = row.courses;
      return {
        id: row.id,
        name: row.name,
        short_id: row.short_id,
        scheduled_tee_off_at: row.scheduled_tee_off_at,
        course_name: course?.name ?? null,
        // isPubliclyViewable garanterer open | manual_approval her.
        registration_mode: row.registration_mode as 'open' | 'manual_approval',
        game_mode: row.game_mode,
        mode_config: row.mode_config,
        hole_segment: row.hole_segment,
        hole_from: row.hole_from,
        hole_to: row.hole_to,
        start_type: row.start_type,
        timezone: row.timezone,
      };
    });
}
