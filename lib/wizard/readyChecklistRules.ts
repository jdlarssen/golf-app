import type { Intent } from '@/lib/wizard/intent';
import type { GameMode } from '@/lib/scoring/modes/types';
import type { GuestOnlyVerdict } from '@/lib/games/guestOnlyRoster';
import { parseDateTimeLocalInZone } from '@/lib/format/zoneTime';
import type { RegistrationMode } from '@/lib/games/registration';

/**
 * The «Klar?» checklist on step 5 (#2282): four rows, each with a status and
 * where «Endre» leads. A projection of the publish gate in `useGameFormState`
 * (`missingForPublish` + its parallel `missingForPublishCodes`, and
 * `teeOffInPast`), never a second copy of the rules: the publish button still
 * reads only `canPublish`. No translator here; the caller passes the messages
 * already translated.
 */

/**
 * #1065: a locale-free code for each item in `missingForPublish` (see
 * `useGameFormState`). Here, not in the hook, so the native app can import
 * these rules (#3097).
 *
 * - 'club' → step 2 (the club choice above the format list, #2439)
 * - 'course' / 'tee_box' / 'tee_off' → step 3 (course)
 * - 'players' → players or teams, step 4
 * - 'allowance' → a setting, the Handicap sheet on step 5
 */
export type MissingForPublishCode =
  | 'club'
  | 'course'
  | 'tee_box'
  | 'tee_off'
  | 'players'
  | 'allowance';

export type ReadyRowKey = 'course' | 'format' | 'teeOff' | 'players';
export type ReadyRowStatus = 'ok' | 'warn' | 'block';
/** A wizard step, the Handicap sheet on step 5, or no «Endre» at all. */
export type ReadyRowTarget = 2 | 3 | 4 | 'handicap' | null;

export type ReadyRow = {
  key: ReadyRowKey;
  status: ReadyRowStatus;
  /** The translated messages behind a `block`, in the gate's order. */
  messages: string[];
  target: ReadyRowTarget;
  /**
   * #2570: the Spillere row is red because every chosen player is a guest
   * (`guestOnlyRoster`). The caller shows the guest sentence then.
   */
  guestsOnly: boolean;
};

/**
 * Exhaustive: a new missing-code fails to compile here until it has a row,
 * so the checklist can never drop a reason the button is grey.
 */
const ROW_FOR_CODE: Record<MissingForPublishCode, ReadyRowKey> = {
  // #2439: the club is chosen on step 2, above the format list.
  club: 'format',
  course: 'course',
  tee_box: 'course',
  tee_off: 'teeOff',
  players: 'players',
  allowance: 'format',
};

const ROW_ORDER: readonly ReadyRowKey[] = ['course', 'format', 'teeOff', 'players'];

export function readyChecklist({
  codes,
  messages,
  teeOffPastMessage,
  intent,
  expectedPlayerCount,
  selectedCount,
  lockGameMode,
  gameMode,
  guestOnly,
  guestGroups = false,
}: {
  codes: readonly MissingForPublishCode[];
  /** `missingForPublish`: same length and order as `codes`. */
  messages: readonly string[];
  /** The translated past-tee-off error when `teeOffInPast`, else `null`. */
  teeOffPastMessage: string | null;
  intent: Intent | undefined;
  expectedPlayerCount: number | undefined;
  selectedCount: number;
  lockGameMode: boolean;
  gameMode: GameMode;
  /**
   * #2570: `guestOnlyRoster` for the chosen players. A `block` also arrives
   * as a 'players' code from the gate, which makes the row red; this only
   * flags the row so the caller shows the guest sentence.
   */
  guestOnly: GuestOnlyVerdict;
  /** #3174: a team or a flight has only guests (`guestOnlyGroups`). Warns, never stops. */
  guestGroups?: boolean;
}): ReadyRow[] {
  const byRow: Record<ReadyRowKey, string[]> = {
    course: [],
    format: [],
    teeOff: [],
    players: [],
  };
  codes.forEach((code, i) => {
    byRow[ROW_FOR_CODE[code]].push(messages[i]);
  });
  // A past tee-off is deliberately not in `missingForPublish` (it is invalid,
  // not missing), so it gets its own line here: without it the grey button
  // had no explanation at all.
  if (teeOffPastMessage) byRow.teeOff.push(teeOffPastMessage);

  // A broken percentage must stay reachable even when the format is locked,
  // or the row would be red with no way on. #2439: a missing club comes
  // first; it is chosen on step 2 and is the first message on the row.
  // #2570: shamble's percentage sits on step 2, under «Tellemåte».
  const hasAllowanceCode = codes.includes('allowance');
  const target: Record<ReadyRowKey, ReadyRowTarget> = {
    course: 3,
    format: codes.includes('club')
      ? 2
      : hasAllowanceCode
        ? gameMode === 'shamble'
          ? 2
          : 'handicap'
        : lockGameMode
          ? null
          : 2,
    teeOff: 3,
    players: 4,
  };

  return ROW_ORDER.map((key) => {
    let status: ReadyRowStatus = byRow[key].length > 0 ? 'block' : 'ok';
    if (
      key === 'players' &&
      status === 'ok' &&
      (guestGroups ||
        (intent === 'kompis' &&
          expectedPlayerCount !== undefined &&
          selectedCount < expectedPlayerCount))
    ) {
      status = 'warn';
    }
    const guestsOnly = key === 'players' && guestOnly === 'block' && status === 'block';
    return { key, status, messages: byRow[key], target: target[key], guestsOnly };
  });
}

/**
 * The tee-off field's wall time in `zone` (the round's, #3099) as an ISO
 * instant, the same conversion `createAndPublishGame` stores. `null` for an
 * empty or unreadable value (`parseDateTimeLocalInZone` throws for both).
 */
export function teeOffIso(scheduledTeeOffAt: string, zone: string): string | null {
  if (scheduledTeeOffAt === '') return null;
  try {
    return parseDateTimeLocalInZone(scheduledTeeOffAt, zone);
  } catch {
    return null;
  }
}

export type PlayersSummary =
  | { key: 'playersSolo' | 'playersPlural' | 'playersUnassigned'; values: { count: number } }
  | { key: 'players1v1' | 'playersUnassignedMatchplay'; values: Record<string, never> }
  | { key: 'teamsBestBall' | 'teamsParStableford'; values: { teams: number } }
  | { key: 'teamsScramble'; values: { teams: number; size: number } }
  /** #2569: «2 lag à 4 og ett à 3 spillere». */
  | {
      key: 'teamsScrambleUneven';
      values: { full: number; size: number; short: number; shortSize: number };
    };

/**
 * The Spillere row's value as a `wizard.ready.*` key: «4 spillere», «2 lag à
 * 2 spillere», «1 v 1». Formats without teams (Wolf, Nassau, Skins …) give
 * only the count; they have nothing to split, so never «(ikke fordelt)».
 */
export function playersSummary({
  count,
  isSolo,
  isMatchplay,
  requiresTeams,
  side1,
  side2,
  teamsCount,
  isBestBall,
  isParStableford,
  isScramble,
  teamSize,
  fullTeamsCount = 0,
  shortTeamsCount = 0,
  shortTeamAllowed = false,
}: {
  count: number;
  isSolo: boolean;
  isMatchplay: boolean;
  requiresTeams: boolean;
  /** Players on side 1 and 2 (singles matchplay). */
  side1: number;
  side2: number;
  /** Teams with at least one player. */
  teamsCount: number;
  isBestBall: boolean;
  isParStableford: boolean;
  /** Texas, Ambrose or Shamble. */
  isScramble: boolean;
  teamSize: number;
  /** #2569: teams with exactly `teamSize`, and with one fewer. */
  fullTeamsCount?: number;
  shortTeamsCount?: number;
  /** #2569: the format allows a team one short (`allowedTeamSizes`). */
  shortTeamAllowed?: boolean;
}): PlayersSummary {
  const players: PlayersSummary = {
    key: count === 1 ? 'playersSolo' : 'playersPlural',
    values: { count },
  };
  if (isSolo) return players;
  if (isMatchplay) {
    return side1 === 1 && side2 === 1
      ? { key: 'players1v1', values: {} }
      : { key: 'playersUnassignedMatchplay', values: {} };
  }
  if (!requiresTeams) return players;
  if (teamsCount === 0) return { key: 'playersUnassigned', values: { count } };
  if (isBestBall) return { key: 'teamsBestBall', values: { teams: teamsCount } };
  if (isParStableford) return { key: 'teamsParStableford', values: { teams: teamsCount } };
  // #2569: full teams and teams one short make up every team, and the format
  // allows the shorter size → name both.
  if (
    isScramble &&
    shortTeamAllowed &&
    shortTeamsCount > 0 &&
    fullTeamsCount + shortTeamsCount === teamsCount
  ) {
    return {
      key: 'teamsScrambleUneven',
      values: { full: fullTeamsCount, size: teamSize, short: shortTeamsCount, shortSize: teamSize - 1 },
    };
  }
  if (isScramble) return { key: 'teamsScramble', values: { teams: teamsCount, size: teamSize } };
  return players;
}

/**
 * Which parts the Format row has after the format's name: the team size when
 * teams are bigger than one. The handicap share is not here (#2457): it stands
 * once, in the Handicap row of the INNSTILLINGER, and the Format row still
 * turns red when the percentage is invalid.
 */
export function formatRowParts({ teamSize }: { teamSize: number }): {
  teamSize: number | null;
} {
  return { teamSize: teamSize > 1 ? teamSize : null };
}

/** The `wizard.ready.checklist.source.*` key for the registration mode (#2447). */
export function sourceKeyFor(mode: RegistrationMode): 'invite' | 'approval' | 'open' {
  if (mode === 'invite_only') return 'invite';
  if (mode === 'manual_approval') return 'approval';
  return 'open';
}

/**
 * The Spillere row's text when the row is not red (#2447). The choice made at
 * the top of step 4 goes after the count: `<players> · <how they come>`. With
 * nobody on the list the row says only how they come, never «0 spillere». A
 * `warn` value is a whole sentence, so it goes last there and nothing follows
 * its full stop (#3209). `source` is `null` for a club tournament, which has no
 * such choice. `emailInvites` is how many get an invitation by email.
 */
export function playersRowParts({
  status,
  selectedCount,
  value,
  pendingNote,
  source,
  emailInvites = null,
}: {
  status: 'ok' | 'warn';
  selectedCount: number;
  value: string;
  pendingNote: string | null;
  source: string | null;
  emailInvites?: string | null;
}): string[] {
  const parts =
    selectedCount === 0 && source
      ? [source, emailInvites]
      : status === 'warn'
        ? [source, pendingNote, emailInvites, value]
        : [value, pendingNote, source, emailInvites];
  return parts.filter((part): part is string => Boolean(part));
}
