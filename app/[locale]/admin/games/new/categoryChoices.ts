import {
  ALL_TEE_GENDERS,
  storedTeeChoice,
  type TeeGenderAvailability,
} from '@/lib/games/teeChoice';
import type { CourseOption, InitialValues, PlayerOption } from './GameForm';

/** #2437: the categories a wizard tee rates. No tee = no restriction yet. */
export function teeGenderAvailabilityOf(
  tee: CourseOption['tee_boxes'][number] | null | undefined,
): TeeGenderAvailability {
  if (!tee) return ALL_TEE_GENDERS;
  return { M: tee.has_mens, D: tee.has_ladies, J: tee.has_juniors };
}

/**
 * The organiser's choices in a round that only has one category per player: a
 * saved round, «Revansje», and a draft from before the wizard kept them apart.
 * Each is read against the tee the player plays from (`storedTeeChoice`).
 */
export function categoryChoicesFromStored(
  values: Pick<InitialValues, 'course_id' | 'tee_box_id' | 'player_genders' | 'player_tee_boxes'>,
  courses: readonly CourseOption[],
  players: readonly PlayerOption[],
): Record<string, 'M' | 'D' | 'J'> {
  const tees = courses.find((c) => c.id === values.course_id)?.tee_boxes ?? [];
  const choices: Record<string, 'M' | 'D' | 'J'> = {};
  for (const [pid, stored] of Object.entries(values.player_genders ?? {})) {
    const own = tees.find((t) => t.id === values.player_tee_boxes?.[pid]);
    const tee = own ?? tees.find((t) => t.id === values.tee_box_id);
    const profile = players.find((p) => p.id === pid);
    const choice = storedTeeChoice(stored, profile, teeGenderAvailabilityOf(tee));
    if (choice) choices[pid] = choice;
  }
  return choices;
}
