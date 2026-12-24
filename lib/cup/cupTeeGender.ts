import { teeGenderOf } from '../games/teeGender';
import { profileTeeGender, type TeeProfile } from '../games/teeChoice';
import type { TeeBoxRatings, TeeGender } from '../games/teeRating';

/**
 * The tee category a player gets in a cup (#3174): by gender, as before, except
 * for a guest added on the junior tee. That guest is stored without a gender
 * (`guestTeeToUserGender`), which read as men's tee. On a tee without a junior
 * rating the guest gets the category every other round would give them.
 */
export function cupTeeGender(
  profile: Partial<TeeProfile> | null | undefined,
  tee: TeeBoxRatings | null | undefined,
): TeeGender {
  const gender = profile?.gender ?? null;
  const level = profile?.level ?? null;
  return gender === null && level === 'junior'
    ? profileTeeGender({ gender, level }, tee)
    : teeGenderOf(gender);
}
