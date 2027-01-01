import type { TeeGenderChoice, UserGender } from './playerGenderDefault';

/** Which tee-gender categories a tee box actually has a rating for. */
export interface TeeGenderAvailability {
  M: boolean;
  D: boolean;
  J: boolean;
}

/**
 * Clamps a player's tee-gender category to one the tee actually rates.
 * Returns `g` when it is available. A junior (`g === 'J'`) on a tee without a
 * junior rating gets the category for their gender when the tee rates it
 * (#3097: a junior girl plays from the ladies' set, not the men's). Otherwise
 * the first available of `['M','D','J']`, otherwise `g` as a last resort
 * (never an empty value).
 *
 * `gender` is the player's `users.gender`, or `null` when it is not known (a
 * guest: a junior guest has no gender). It is required so every caller says
 * what it knows; `null` keeps the first-available rule.
 *
 * Lives here, not in the web wizard's hook, because both wizards need it. Both
 * clamp when they read the category (`resolveTeeGender`), never when the tee
 * changes: a clamped value that is stored loses what the player had. One rule,
 * one home (AGENTS trap 4).
 */
export function clampGenderToTee(
  g: TeeGenderChoice,
  avail: TeeGenderAvailability,
  gender: UserGender,
): TeeGenderChoice {
  if (avail[g]) return g;
  if (g === 'J') {
    const own = gender === 'ladies' ? 'D' : gender === 'mens' ? 'M' : null;
    if (own && avail[own]) return own;
  }
  const fallback = (['M', 'D', 'J'] as const).find((c) => avail[c]);
  return fallback ?? g;
}
