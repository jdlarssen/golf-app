import 'server-only';
import { cache } from 'react';
import { getAdminClient } from '@/lib/supabase/admin';
import type { RegistrationMode, RegistrationType } from './registration';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';
import { inBundle } from './roundBundle';

/**
 * Public-landing-side henter `games`-rad via 8-char short_id. Bruker
 * admin-client for å bypass RLS — vanlig SELECT-policy gater på admin OR
 * game_players-membership, og en uautentisert (eller helt ny) bruker som
 * lander på `/signup/[shortId]` matcher ingen av delene. Returnerer bare
 * felter som er trygge å eksponere uten autentisering: base-info om spillet
 * pluss påmeldings-modus.
 *
 * `mode_config` er inkludert fordi team-flyten leser `team_size` for å
 * vite hvor mange slots kaptein-formen skal vise. Solo-modi har
 * `team_size: 1` og leser ikke feltet uansett.
 */

export type ShortIdGame = {
  id: string;
  name: string;
  short_id: string;
  status: 'draft' | 'scheduled' | 'active' | 'finished';
  registration_mode: RegistrationMode;
  registration_type: RegistrationType;
  game_mode: GameMode;
  mode_config: GameModeConfig;
  course_id: string | null;
  // #624 — banenavn for re-lokalisering av auto-genererte spillnavn ved visning.
  courses: { name: string } | null;
  // #2266 — «{tee} tee» on the invitation card. Poster level, not roster;
  // null when the game has no tee box (migration 0011).
  tee_box: { name: string } | null;
  scheduled_tee_off_at: string | null;
  // #3099: the clock the tee-off is shown on (`games.timezone`). Optional so
  // literal constructors/tests need not set it: missing reads as Oslo.
  timezone?: string;
  created_by: string | null;
  group_id: string | null;
  // #369: «Slipp venner direkte inn» — kun relevant for manual_approval.
  let_friends_skip_gate: boolean;
  // #543: arrangøren kan stenge påmeldingen manuelt.
  signups_closed_at: string | null;
  // #2482: arrangørens tak, frist og venteliste. Valgfrie så literal-
  // konstruktører/tester ikke må sette dem: `isSignupClosed` og
  // `effectiveRegistrationCap` leser manglende felt som «ikke satt».
  signup_deadline?: string | null;
  registration_cap?: number | null;
  waitlist_enabled?: boolean;
  // #1049: startkontingent + betalingsmåte — vises i påmeldingsflyten så folk
  // vet kostnaden før de melder seg på. Trygge å eksponere uten autentisering.
  entry_fee_kr: number;
  payment_link: string | null;
  // #1051: premiebordet vises i påmeldingsflyten (før innlogging). Rå jsonb —
  // konsumenten kaller safeParsePrizes. Trygt å eksponere uten autentisering.
  // Valgfri så literal-konstruktører/tester ikke må sette den (safeParse → []).
  prizes?: unknown;
  // #3174: a cup round and the matches that read it take no signups.
  tournament_id?: string | null;
  is_round_card?: boolean;
  source_game_id?: string | null;
};

// React.cache: generateMetadata + page (#1022) slår begge opp samme shortId i
// samme request — dedupliseres til én DB-runde. No-op utenfor render (actions).
export const getGameByShortId = cache(async function getGameByShortId(
  shortId: string,
): Promise<ShortIdGame | null> {
  // Defensiv lengde-/charset-sjekk før DB-call. CHECK-constraint i migrasjon
  // 0040 håndhever det samme på DB-nivå, men vi sparer en round-trip på
  // åpenbart ugyldige inputs (typos i URL, scrapers, osv).
  if (!/^[0-9a-z]{8}$/.test(shortId)) {
    return null;
  }

  const admin = getAdminClient();
  const { data, error } = await admin
    .from('games')
    .select(
      'id, name, short_id, status, registration_mode, registration_type, game_mode, mode_config, course_id, courses(name), tee_box:tee_boxes!games_tee_box_id_fkey(name), scheduled_tee_off_at, timezone, created_by, group_id, let_friends_skip_gate, signups_closed_at, signup_deadline, registration_cap, waitlist_enabled, entry_fee_kr, payment_link, prizes, tournament_id, is_round_card, source_game_id',
    )
    .eq('short_id', shortId)
    .maybeSingle<ShortIdGame>();

  if (error) {
    console.error('[getGameByShortId] lookup failed', error);
    return null;
  }
  if (!data?.tournament_id) return data;
  // #3174: whoever signs up on a cup round that matches read is in no match, and
  // the round can not start. So its signup is closed, for the page, the app and
  // every write.
  try {
    const bundled = await inBundle(admin, data.id, { ...data, tournament_id: data.tournament_id });
    return bundled ? { ...data, signups_closed_at: data.signups_closed_at ?? new Date().toISOString() } : data;
  } catch (err) {
    console.error('[getGameByShortId] bundle lookup failed', err);
    return null;
  }
});
