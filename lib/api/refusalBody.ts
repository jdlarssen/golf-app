/** Codes newer than an app build in use, and the closest one it has a sentence for. */
const KNOWN_CODE: Record<string, string> = {
  cup_roster_locked: 'game_locked',
  player_outside_matches: 'unassigned_teams',
  derived_match_locked: 'not_scheduled',
  waits_for_round: 'not_scheduled',
};

/**
 * The body of a refusal from an app route. An app build in use must always get a
 * code it knows in `error`; a reason it was built without comes in `reason`, which
 * newer builds read first (#3174).
 */
export function refusalBody(code: string): { error: string; reason?: string } {
  const known = KNOWN_CODE[code];
  return known ? { error: known, reason: code } : { error: code };
}
