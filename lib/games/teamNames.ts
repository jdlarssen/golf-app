// lib/games/teamNames.ts
// #2479: the names a game's teams carry (`games.team_names`, migration 0270).
// The column is one JSON object, the team number as a text key and the name as
// the value. A team without a key is «Lag N». Pure, with no Next or Supabase
// import, so the app reads the same rules. The length rule is the signup's
// (`validateTeamName`, `TEAM_NAME_MIN`/`TEAM_NAME_MAX`), one home for both.
import { validateTeamName, type TeamNameValidationError } from '@/lib/games/teamName';

export type TeamNames = Record<number, string>;

/**
 * Reads `games.team_names` as team number → name. Anything of the wrong shape
 * (null, an array, a key that is not a positive whole number, a value that is
 * not text or is empty after trim) is left out, so a reader never fails on it.
 */
export function parseTeamNames(json: unknown): TeamNames {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) return {};
  const names: TeamNames = {};
  for (const [key, value] of Object.entries(json as Record<string, unknown>)) {
    if (!/^[1-9][0-9]{0,8}$/.test(key)) continue;
    if (typeof value !== 'string') continue;
    const name = value.trim();
    if (name.length === 0) continue;
    names[Number(key)] = name;
  }
  return names;
}

/** The team's name when it has one, else `fallback(teamNumber)` («Lag 3»). */
export function teamDisplayName(
  names: TeamNames | null | undefined,
  teamNumber: number,
  fallback: (teamNumber: number) => string,
): string {
  return names?.[teamNumber] ?? fallback(teamNumber);
}

/** What the organiser typed, trimmed; empty text is «no name» (null). */
export function normaliseTeamNameInput(raw: string | null | undefined): string | null {
  const name = (raw ?? '').trim();
  return name.length === 0 ? null : name;
}

/**
 * The check for a name on a team card: no name is fine, a name follows the
 * signup's rule (3-40 characters after trim). Same error codes as the signup.
 */
export function validateTeamCardName(
  raw: string | null | undefined,
): Exclude<TeamNameValidationError, { code: 'teamNameEmpty' }> | null {
  const name = normaliseTeamNameInput(raw);
  if (name === null) return null;
  const error = validateTeamName(name);
  return error && error.code !== 'teamNameEmpty' ? error : null;
}

/**
 * The object to write to `games.team_names`: the named teams among
 * `teamsWithPlayers`, as text keys. A name on a team without players is left
 * out, and so is an empty one.
 */
export function buildTeamNamesPayload(
  names: TeamNames,
  teamsWithPlayers: Iterable<number>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const team of [...new Set(teamsWithPlayers)].sort((a, b) => a - b)) {
    const name = normaliseTeamNameInput(names[team]);
    if (name !== null) out[String(team)] = name;
  }
  return out;
}
