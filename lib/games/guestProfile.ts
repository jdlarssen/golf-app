import { toSignedHcp } from '@/lib/handicap/sign';
import { PLAYER_NAME_MAX } from '@/lib/moderation/textLimits';
import { HCP_MAX, HCP_MIN, parseHcpMagnitude } from '@/lib/users/profileInput';
import { teeChoiceToDb } from '@/lib/games/teeChoice';

/**
 * What a guest is, before anything is written (#1009, #3097). Pure and
 * client-safe: the server paths (`createGuestPlayer.ts`, which re-exports all
 * of it) and the native app's «Legg til gjest» form read the same rule, so a
 * name or handicap the server refuses is refused on the phone first, with the
 * same error code (AGENTS trap 4).
 */

/** Tee-kategori fra gjeste-skjemaet — samme M/D/J-vokabular som wizard-en. */
export type GuestTee = 'M' | 'D' | 'J';

export type GuestProfile = {
  name: string;
  /** Signert WHS-index (plusshandicap lagret negativt, jf. lib/handicap/sign). */
  hcpIndex: number;
  tee: GuestTee;
};

export type GuestValidationError =
  | 'guest_invalid_name'
  | 'guest_invalid_hcp'
  | 'guest_invalid_tee';

export type ParseGuestProfileResult =
  | { ok: true; profile: GuestProfile }
  | { ok: false; error: GuestValidationError };

/**
 * Parse + valider rå skjemafelter for en gjest. Magnituden leses av
 * `parseHcpMagnitude`, med samme formatsjekk og grenser som profilen (#2048),
 * og den signerte verdien må ligge i [HCP_MIN, HCP_MAX]. Plusshandicap tastes
 * med ledende «+» («+2» → -2, via `toSignedHcp`) siden gjeste-skjemaet ikke
 * har eget plus-checkbox-felt.
 */
export function parseGuestProfile(raw: {
  name: unknown;
  hcp: unknown;
  tee: unknown;
}): ParseGuestProfileResult {
  const name = String(raw.name ?? '').trim();
  if (name.length === 0 || name.length > PLAYER_NAME_MAX) {
    return { ok: false, error: 'guest_invalid_name' };
  }

  const tee = String(raw.tee ?? '');
  if (tee !== 'M' && tee !== 'D' && tee !== 'J') {
    return { ok: false, error: 'guest_invalid_tee' };
  }

  const hcpRaw = String(raw.hcp ?? '').trim();
  if (hcpRaw === '') return { ok: false, error: 'guest_invalid_hcp' };
  const isPlus = hcpRaw.startsWith('+');
  const magnitude = parseHcpMagnitude(isPlus ? hcpRaw.slice(1) : hcpRaw);
  if (magnitude === null) return { ok: false, error: 'guest_invalid_hcp' };
  const hcpIndex = toSignedHcp(magnitude, isPlus);
  if (hcpIndex < HCP_MIN || hcpIndex > HCP_MAX) {
    return { ok: false, error: 'guest_invalid_hcp' };
  }

  return { ok: true, profile: { name, hcpIndex, tee } };
}

/** M/D/J → game_players.tee_gender (styrer per-kjønn par/rating på tee-en). */
export function guestTeeToTeeGender(tee: GuestTee): 'mens' | 'ladies' | 'juniors' {
  return teeChoiceToDb(tee);
}

/** M/D/J → users.gender. user_gender-enumet har ingen junior-verdi → null. */
export function guestTeeToUserGender(tee: GuestTee): 'mens' | 'ladies' | null {
  return tee === 'M' ? 'mens' : tee === 'D' ? 'ladies' : null;
}

/** M/D/J → users.level. Junior-tee-valget er det eneste junior-signalet vi har. */
export function guestTeeToLevel(tee: GuestTee): 'junior' | 'normal' {
  return tee === 'J' ? 'junior' : 'normal';
}
