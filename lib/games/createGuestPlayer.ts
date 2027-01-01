import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { textGuardError } from '@/lib/moderation/textGuardError';
import { isMiniCupRosterLocked } from '@/lib/games/miniCupGuard';
import {
  guestTeeToLevel,
  guestTeeToTeeGender,
  guestTeeToUserGender,
  type GuestProfile,
  type GuestTee,
} from '@/lib/games/guestProfile';
import { GUEST_EMAIL_DOMAIN } from '@/lib/games/guestEmail';
import { isKnockoutPlayerTwice, KNOCKOUT_PLAYER_TWICE } from '@/lib/knockout/ballGuard';

// The pure half (#3097): the native app validates a guest with the same rule
// before it calls `POST /api/games/guests`. Re-exported so no web caller moves.
export {
  guestTeeToLevel,
  guestTeeToTeeGender,
  guestTeeToUserGender,
  parseGuestProfile,
  type GuestProfile,
  type GuestTee,
  type GuestValidationError,
  type ParseGuestProfileResult,
} from '@/lib/games/guestProfile';

/**
 * Gjestespiller-lite (#1009): en gjest er en EKTE bruker-rad («skygge-bruker»)
 * med plassholder-e-post på et subdomene uten MX — adressen kan aldri motta
 * OTP, så kontoen er utilgjengelig til arrangøren claimer den over på gjestens
 * ekte e-post. Hele scoring-/leaderboard-/RLS-maskineriet ser gjesten som en
 * vanlig spiller; `users.is_guest` styrer kun stats-/mail-eksklusjoner og
 * «Gjest»-chipen.
 *
 * Alle skriv går via service-role (`getAdminClient`) — kontrakt-beslutning 8:
 * klient-side inserts av vilkårlige user_ids skal fortsatt blokkeres av
 * invite-eligibility-guarden (0115), og `is_guest` er selv-endrings-sperret
 * av guard_users_self_update (0127).
 */

// The pure half (#3138): the native app checks a claim address with the same
// rule. Re-exported so no web caller moves.
export { GUEST_EMAIL_DOMAIN, isGuestPlaceholderEmail } from '@/lib/games/guestEmail';

/**
 * Hvilke av `userIds` er gjester (users.is_guest)? Brukes av publish-/edit-
 * flytene til å rute gjeste-rader via service-role-insert (0115-guarden ville
 * ellers blokkert en ikke-admin-arrangørs klient-insert av en skygge-bruker —
 * gjesten er verken venn, medspiller eller klubbmedlem).
 *
 * Feiler oppslaget returneres tomt sett: gjeste-radene går da klient-veien og
 * feiler kontrollert i guarden (kompensert rollback + db_players-feil) i
 * stedet for å omgå den.
 */
export async function findGuestIds(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('users')
    .select('id')
    .in('id', userIds)
    .eq('is_guest', true);
  if (error) {
    console.error('[findGuestIds] lookup failed', error);
    return new Set();
  }
  return new Set((data ?? []).map((r) => r.id));
}

export type GuestCreateError =
  // The word filter (0259) refused the name.
  | 'blocked_word'
  | 'guest_auth_create_failed'
  | 'guest_profile_update_failed'
  | 'guest_roster_insert_failed';

export type CreateGuestUserResult =
  | { ok: true; userId: string; placeholderEmail: string }
  | { ok: false; error: GuestCreateError };

type CreateGuestOpts = {
  /** Testbar retry-pause for polling på trigger-opprettet users-rad. */
  retryDelayMs?: number;
};

/**
 * Who makes the guest. Stored as `users.guest_created_by` (0251): a guest goes
 * on a non-admin's roster only when that person made the guest, or already
 * has the guest in a round of their own (`lib/games/guestOwnership.ts`).
 */
type GuestCreator = { createdBy: string };

const PROFILE_UPDATE_ATTEMPTS = 5;

/**
 * Opprett skygge-brukeren: GoTrue admin `createUser` (trigger
 * `on_auth_user_created` lager `public.users`-raden i samme transaksjon) →
 * oppdater profil-feltene + `is_guest` + `profile_completed_at`.
 *
 * `profile_completed_at` MÅ settes: start-gaten (`incomplete_profile_ids`)
 * nekter å starte et spill med ukomplette profiler, spillsidene merker raden
 * «Venter på profil» (#2441), og invitasjons-orphan-sweeperen i admin/spillere
 * sletter auth-brukere uten den.
 *
 * Kompensasjon: feiler profil-oppdateringen slettes auth-brukeren
 * (FK-cascade rydder public.users) så ingen halvferdig skygge-rad blir igjen.
 */
export async function createGuestUser(
  profile: GuestProfile,
  creator: GuestCreator,
  opts?: CreateGuestOpts,
): Promise<CreateGuestUserResult> {
  const admin = getAdminClient();
  const placeholderEmail = `gjest+${crypto.randomUUID()}@${GUEST_EMAIL_DOMAIN}`;

  const { data, error } = await admin.auth.admin.createUser({
    email: placeholderEmail,
    email_confirm: true,
  });
  if (error || !data?.user) {
    console.error('[createGuestUser] auth createUser failed', error);
    return { ok: false, error: 'guest_auth_create_failed' };
  }
  const userId = data.user.id;

  // Triggeren inserter public.users i samme transaksjon som auth-raden, så
  // raden finnes normalt umiddelbart — kort poll absorberer replikerings-lag
  // (samme mønster som e2e seedEphemeralPlayers).
  const retryDelayMs = opts?.retryDelayMs ?? 200;
  const nowIso = new Date().toISOString();
  let updated = false;
  // The last attempt's error, so the log below tells a DB error from 0 rows.
  let lastUpdateError: unknown = null;
  let blocked = false;
  for (let attempt = 0; attempt < PROFILE_UPDATE_ATTEMPTS && !updated && !blocked; attempt++) {
    const { data: rows, error: updateError } = await admin
      .from('users')
      .update({
        name: profile.name,
        hcp_index: profile.hcpIndex,
        handicap_updated_at: nowIso,
        gender: guestTeeToUserGender(profile.tee),
        level: guestTeeToLevel(profile.tee),
        is_guest: true,
        guest_created_by: creator.createdBy,
        profile_completed_at: nowIso,
      })
      .eq('id', userId)
      .select('id');
    lastUpdateError = updateError;
    updated = (rows ?? []).length > 0;
    // The answer is the same however many times the name is sent.
    blocked = textGuardError(updateError) === 'blocked_word';
    if (!updated && !blocked && retryDelayMs > 0) {
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }

  if (!updated) {
    console.error('[createGuestUser] profile update failed — compensating deleteUser', {
      userId,
      error: lastUpdateError,
    });
    // auth-js returns its error instead of throwing it; the catch is for throws.
    try {
      const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
      if (deleteError) {
        console.error('[createGuestUser] compensating deleteUser failed', { userId, error: deleteError });
      }
    } catch (err) {
      console.error('[createGuestUser] compensating deleteUser failed', err);
    }
    return { ok: false, error: blocked ? 'blocked_word' : 'guest_profile_update_failed' };
  }

  return { ok: true, userId, placeholderEmail };
}

/**
 * `game_locked`: the minicup started after the caller read the status (#3199).
 * `knockout_player_twice`: they are in another ball of the same knockout round.
 */
export type CreateGuestPlayerResult =
  | { ok: true; userId: string }
  | { ok: false; error: GuestCreateError | 'game_locked' | typeof KNOCKOUT_PLAYER_TWICE };

/**
 * Skygge-bruker + roster-rad i én operasjon (roster-cockpit-flatene).
 * Insertet går via service-role — invite-eligibility-guarden (0115) no-oper
 * for service-role og forblir urørt for klient-side skriv.
 *
 * `accepted_at` settes til nå: en gjest kan aldri selv bekrefte deltakelse
 * (ingen innlogging), og arrangøren har per definisjon avklart den — uten
 * dette ville gjesten stått som «Ikke bekreftet» for alltid.
 *
 * Kompensasjon: feiler roster-insertet slettes auth-brukeren (cascade rydder
 * users-raden) så gjesten aldri eksisterer uten spillet den ble laget for.
 *
 * `again` (#3174) is a guest from before, already checked with `canUseGuestAgain`:
 * only the roster row is written. They stand in other rounds, so they are never
 * deleted here, and a row that is there already is the answer to a second tap.
 *
 * `seatTee` is the category of the row when the tee does not rate the guest's own.
 */
export async function createGuestPlayer(
  gameId: string,
  profile: GuestProfile,
  creator: GuestCreator,
  opts: CreateGuestOpts & { again?: string | null; seatTee?: GuestTee } = {},
): Promise<CreateGuestPlayerResult> {
  const { again } = opts;
  const created = again ? ({ ok: true, userId: again } as const) : await createGuestUser(profile, creator, opts);
  if (!created.ok) return created;

  const admin = getAdminClient();
  const { error: insertError } = await admin.from('game_players').insert({
    game_id: gameId,
    user_id: created.userId,
    team_number: null,
    flight_number: null,
    course_handicap: null,
    tee_gender: guestTeeToTeeGender(opts.seatTee ?? profile.tee),
    accepted_at: new Date().toISOString(),
  });

  if (insertError && !(again && insertError.code === '23505')) {
    console.error('[createGuestPlayer] roster insert failed', { gameId, again, error: insertError });
    if (!again) await deleteNewGuest(gameId, created.userId);
    if (isKnockoutPlayerTwice(insertError)) return { ok: false, error: KNOCKOUT_PLAYER_TWICE };
    return {
      ok: false,
      error: isMiniCupRosterLocked(insertError) ? 'game_locked' : 'guest_roster_insert_failed',
    };
  }

  return { ok: true, userId: created.userId };
}

/** Best effort: a failure is logged, and the organiser gets the answer of the roster insert. */
async function deleteNewGuest(gameId: string, userId: string): Promise<void> {
  try {
    const { error } = await getAdminClient().auth.admin.deleteUser(userId);
    if (error) console.error('[createGuestPlayer] compensating deleteUser failed', { gameId, userId, error });
  } catch (err) {
    console.error('[createGuestPlayer] compensating deleteUser failed', err);
  }
}
