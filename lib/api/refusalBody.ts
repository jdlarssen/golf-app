/**
 * The body of a refusal from an app route. An app build in use must always get a
 * code it knows in `error`; a reason it was built without comes in `reason`, which
 * newer builds read first (#3174).
 */
export function refusalBody(code: string): { error: string; reason?: string } {
  return code === 'cup_roster_locked' ? { error: 'game_locked', reason: code } : { error: code };
}
