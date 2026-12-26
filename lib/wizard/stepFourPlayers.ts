/**
 * Step 4 of the new-game wizard: is the roster complete for the format, and if
 * not, what is the first thing missing («Mangler: lagfordeling (lag à 2)»)?
 *
 * One home for the web (`useGameFormState`: `playersValidForMode` and the
 * player items of `missingForPublish`) and the app's step 4 and team screen
 * (#3097 PR 5). Moved here unchanged from the web hook. The scramble family's
 * team-handicap percent is a config value; the web adds it on top of `valid`.
 *
 * The missing item is a key in `wizard.form.missing` plus its values; each
 * surface translates it.
 *
 * Pure: no React, no `Intl`, import-safe for the app.
 */

import { isMatchplayMode } from '@/lib/games/matchplaySides';
import { START_COUNT_RANGES, fitsStartCount } from '@/lib/games/startPlayerCount';
import {
  MAX_TEAM_NUMBER,
  allowedTeamSizes,
  splitIntoTeams,
  teamRosterBalance,
} from '@/lib/games/teamFormatLimits';
import { isValidTeamHandicapSumPct } from '@/lib/games/teamHandicapUnit';
import { isStablefordFamily, type GameMode } from '@/lib/scoring/modes/types';

/** Team numbers in the map, ascending. */
function teamNumbersOf(playersByTeam: Record<number, string[]>): number[] {
  return Object.keys(playersByTeam)
    .map(Number)
    .sort((a, b) => a - b);
}

// Pure, React-free helper that encodes the shared validity logic for the four
// scramble-family formats (Texas, Ambrose, Shamble, Florida). Previously this
// logic was copy-pasted verbatim in four consecutive blocks inside the hook.
//
// Callers supply the format, the current team-assignment maps and a
// `handicapPct` value (% of the sum, as stored). Every non-empty team must have
// a size `allowedTeamSizes` allows — the team size, or one fewer where the
// format has it (#2569: 4/4/3) — and at least one team must be full; that rule
// lives in `lib/games/teamFormatLimits.ts` with the server validator. The pct
// must lie within 0–100 % of the team average — `isValidTeamHandicapSumPct`,
// the cap's one home (#2566):
//   Texas    → requireIntegerPct=false (fractional since #2009: 80 % of the
//                                       average on a 3-team is 26.67)
//   Ambrose  → requireIntegerPct=false (12.5 is the 4-team default)
//   Florida  → requireIntegerPct=false (same as Ambrose)
//   Shamble  → handicapPct=undefined   (no pct term; handicapPctValid always true)
//
// Mirrors the server-side validators in lib/games/gamePayload.ts — if those
// change, this function must change too ("a rule has one home", AGENTS.md).
export interface ValidateTeamSizeFormatArgs {
  mode: GameMode;
  /** Champagne's «N beste» (#2569): a team needs at least N players. */
  shambleCount?: number;
  playersByTeam: Record<number, string[]>;
  selectedPlayerIds: string[];
  teamByPlayer: Record<string, number>;
  teamSize: number;
  handicapPct: number | undefined;
  requireIntegerPct: boolean;
}

export interface ValidateTeamSizeFormatResult {
  teamsBalanced: boolean;
  hasAtLeastOneTeam: boolean;
  handicapPctValid: boolean;
  playersValid: boolean;
}

export function validateTeamSizeFormat({
  mode,
  shambleCount,
  playersByTeam,
  selectedPlayerIds,
  teamByPlayer,
  teamSize,
  handicapPct,
  requireIntegerPct,
}: ValidateTeamSizeFormatArgs): ValidateTeamSizeFormatResult {
  const teamCounts = teamNumbersOf(playersByTeam)
    .map((t) => playersByTeam[t].length)
    .filter((count) => count > 0);
  const { allAllowed: teamsBalanced, hasFullTeam: hasAtLeastOneTeam } = teamRosterBalance(
    teamCounts,
    teamSize,
    allowedTeamSizes(mode, teamSize, shambleCount),
  );
  const handicapPctValid =
    handicapPct === undefined
      ? true
      : (!requireIntegerPct || Number.isInteger(handicapPct)) &&
        isValidTeamHandicapSumPct(handicapPct, teamSize);
  const playersValid =
    selectedPlayerIds.length >= teamSize &&
    selectedPlayerIds.every((pid) => teamByPlayer[pid] !== undefined) &&
    teamsBalanced &&
    hasAtLeastOneTeam &&
    handicapPctValid;

  return { teamsBalanced, hasAtLeastOneTeam, handicapPctValid, playersValid };
}

/** The `wizard.form.missing` keys step 4 can name. */
export type StepFourMissingKey =
  | 'twoPlayers'
  | 'oneMorePlayer'
  | 'tooManyMatchplay'
  | 'onePerSide'
  | 'bestBallMin'
  | 'bestBallOdd'
  | 'bestBallAssign'
  | 'flightAssign'
  | 'min2players'
  | 'evenCount'
  | 'parAssign'
  | 'minCountPlayers'
  | 'teamOdd2'
  | 'teamOdd3'
  | 'teamOdd4'
  | 'teamOdd3Short'
  | 'teamOdd4Short'
  | 'teamAssign2'
  | 'teamAssign3'
  | 'teamAssign4'
  | 'wolfUnderMin'
  | 'wolfTooMany'
  | 'nassauMin'
  | 'nassauTooMany'
  | 'skinsTooMany'
  | 'bbbTooMany'
  | 'ninesUnderMin'
  | 'ninesTooMany'
  | 'rrUnderMin'
  | 'rrTooMany'
  | 'aceyTooMany'
  | 'miniCupTooMany'
  | 'mixedRoundTooMany'
  | 'patsomeUnderMin'
  | 'patsomeOdd'
  | 'patsomeAssign'
  | 'teamMatchplayUnderMin'
  | 'teamMatchplayTooMany'
  | 'teamMatchplayAssign'
  | 'soloMin';

export type StepFourMissing =
  | { key: 'minCountPlayers'; values: { count: number } }
  | {
      key:
        | 'wolfUnderMin'
        | 'nassauMin'
        | 'ninesUnderMin'
        | 'rrUnderMin'
        | 'patsomeUnderMin'
        | 'teamMatchplayUnderMin';
      values: { remaining: number };
    }
  | { key: Exclude<StepFourMissingKey, 'minCountPlayers' | 'wolfUnderMin' | 'nassauMin' | 'ninesUnderMin' | 'rrUnderMin' | 'patsomeUnderMin' | 'teamMatchplayUnderMin'> };

/**
 * The lag-à-2/3/4 variants of the «går ikke opp» and «lagfordeling» lines. Where a
 * team may be one short (#2569, `allowedTeamSizes`), the line names both sizes.
 */
function teamOddKey(teamSize: number, shortAllowed: boolean): StepFourMissingKey {
  if (teamSize === 2) return 'teamOdd2';
  if (teamSize === 3) return shortAllowed ? 'teamOdd3Short' : 'teamOdd3';
  return shortAllowed ? 'teamOdd4Short' : 'teamOdd4';
}

function teamAssignKey(teamSize: number): StepFourMissingKey {
  if (teamSize === 2) return 'teamAssign2';
  if (teamSize === 3) return 'teamAssign3';
  return 'teamAssign4';
}

const FIXED_COUNT = {
  wolf: { under: 'wolfUnderMin', over: 'wolfTooMany' },
  nassau: { under: 'nassauMin', over: 'nassauTooMany' },
  skins: { under: 'nassauMin', over: 'skinsTooMany' },
  bingo_bango_bongo: { under: 'nassauMin', over: 'bbbTooMany' },
  nines: { under: 'ninesUnderMin', over: 'ninesTooMany' },
  round_robin: { under: 'rrUnderMin', over: 'rrTooMany' },
  acey_deucey: { under: 'ninesUnderMin', over: 'aceyTooMany' },
  mini_cup: { under: 'rrUnderMin', over: 'miniCupTooMany' },
  mixed_round: { under: 'rrUnderMin', over: 'mixedRoundTooMany' },
} as const;
type FixedCountMode = keyof typeof FIXED_COUNT;

const isFixedCount = (mode: GameMode): mode is FixedCountMode => mode in FIXED_COUNT;

/**
 * The roster against the format. `teamSize` is the wizard's team size (1 for
 * solo formats); `shambleCount` is champagne's «N beste», else 2.
 *
 * `valid` is the web's `playersValidForMode` without the scramble family's
 * percent; `missing` is the first player item of `missingForPublish`, `null`
 * when nothing is missing. The caller skips both when the list is optional.
 */
export function stepFourPlayers({
  gameMode,
  teamSize,
  shambleCount,
  selectedPlayerIds,
  teamByPlayer,
  flightByPlayer,
}: {
  gameMode: GameMode;
  teamSize: number;
  shambleCount?: number;
  selectedPlayerIds: readonly string[];
  teamByPlayer: Readonly<Record<string, number>>;
  flightByPlayer: Readonly<Record<string, number>>;
}): { valid: boolean; missing: StepFourMissing | null } {
  const ids = [...selectedPlayerIds];
  const n = ids.length;
  const playersByTeam: Record<number, string[]> = {};
  for (const pid of ids) {
    const t = teamByPlayer[pid];
    if (t && t >= 1 && t <= MAX_TEAM_NUMBER) (playersByTeam[t] ??= []).push(pid);
  }
  const onTeam = (t: number) => playersByTeam[t]?.length ?? 0;
  const allAssigned = ids.every((pid) => teamByPlayer[pid] !== undefined);
  const teamMap = { ...teamByPlayer };

  const isSolo = teamSize === 1 && (isStablefordFamily(gameMode) || gameMode === 'solo_strokeplay');
  const isBestBall = gameMode === 'best_ball' && teamSize === 2;
  const isParStableford = isStablefordFamily(gameMode) && teamSize === 2;
  const isTeamMatchplay = isMatchplayMode(gameMode) && gameMode !== 'singles_matchplay';
  const scramble =
    gameMode === 'texas_scramble' ||
    gameMode === 'ambrose' ||
    gameMode === 'florida_scramble' ||
    gameMode === 'shamble';

  // Pairs (best ball, par-stableford, patsome): the same check as the web's `pairTeams`.
  const pairTeams = validateTeamSizeFormat({
    mode: gameMode,
    playersByTeam,
    selectedPlayerIds: ids,
    teamByPlayer: teamMap,
    teamSize: 2,
    handicapPct: undefined,
    requireIntegerPct: false,
  });
  const pairCountSplits = splitIntoTeams(n, 2, allowedTeamSizes(gameMode, 2)) !== null;
  const teamsComplete = pairTeams.playersValid && pairCountSplits;
  const flightsComplete =
    teamsComplete &&
    ids.every(
      (pid) =>
        Number.isInteger(flightByPlayer[pid]) &&
        flightByPlayer[pid]! >= 1 &&
        flightByPlayer[pid]! <= MAX_TEAM_NUMBER,
    );
  const pairsAssigned = allAssigned && pairTeams.teamsBalanced && pairTeams.hasAtLeastOneTeam;

  if (gameMode === 'singles_matchplay') {
    const valid = n === 2 && onTeam(1) === 1 && onTeam(2) === 1;
    if (n === 0) return { valid, missing: { key: 'twoPlayers' } };
    if (n === 1) return { valid, missing: { key: 'oneMorePlayer' } };
    if (n > 2) return { valid, missing: { key: 'tooManyMatchplay' } };
    return { valid, missing: valid ? null : { key: 'onePerSide' } };
  }
  if (isBestBall) {
    const valid = teamsComplete && flightsComplete;
    if (n < 2) return { valid, missing: { key: 'bestBallMin' } };
    if (!pairCountSplits) return { valid, missing: { key: 'bestBallOdd' } };
    if (!teamsComplete) return { valid, missing: { key: 'bestBallAssign' } };
    return { valid, missing: flightsComplete ? null : { key: 'flightAssign' } };
  }
  if (isParStableford) {
    const valid = n >= 2 && pairCountSplits && pairsAssigned;
    if (n < 2) return { valid, missing: { key: 'min2players' } };
    if (!pairCountSplits) return { valid, missing: { key: 'evenCount' } };
    return { valid, missing: valid ? null : { key: 'parAssign' } };
  }
  if (scramble) {
    const allowed = allowedTeamSizes(gameMode, teamSize, shambleCount);
    const valid = validateTeamSizeFormat({
      mode: gameMode,
      shambleCount,
      playersByTeam,
      selectedPlayerIds: ids,
      teamByPlayer: teamMap,
      teamSize,
      handicapPct: undefined,
      requireIntegerPct: false,
    }).playersValid;
    if (n < teamSize) return { valid, missing: { key: 'minCountPlayers', values: { count: teamSize } } };
    if (splitIntoTeams(n, teamSize, allowed) === null) {
      return { valid, missing: { key: teamOddKey(teamSize, allowed.has(teamSize - 1)) } as StepFourMissing };
    }
    return { valid, missing: valid ? null : ({ key: teamAssignKey(teamSize) } as StepFourMissing) };
  }
  if (isFixedCount(gameMode)) {
    const { min, max } = START_COUNT_RANGES[gameMode];
    const valid = fitsStartCount(gameMode, n);
    if (n < min) {
      return { valid, missing: { key: FIXED_COUNT[gameMode].under, values: { remaining: min - n } } };
    }
    return { valid, missing: n > max ? { key: FIXED_COUNT[gameMode].over } : null };
  }
  if (gameMode === 'patsome') {
    const valid = n >= 4 && pairCountSplits && pairsAssigned;
    if (n < 4) return { valid, missing: { key: 'patsomeUnderMin', values: { remaining: 4 - n } } };
    if (!pairCountSplits) return { valid, missing: { key: 'patsomeOdd' } };
    return { valid, missing: valid ? null : { key: 'patsomeAssign' } };
  }
  if (isTeamMatchplay) {
    const valid =
      n === 4 &&
      allAssigned &&
      onTeam(1) === 2 &&
      onTeam(2) === 2 &&
      teamNumbersOf(playersByTeam).every((t) => t <= 2 || onTeam(t) === 0);
    if (n < 4) return { valid, missing: { key: 'teamMatchplayUnderMin', values: { remaining: 4 - n } } };
    if (n > 4) return { valid, missing: { key: 'teamMatchplayTooMany' } };
    return { valid, missing: valid ? null : { key: 'teamMatchplayAssign' } };
  }
  // Solo, and any other format (the web's last branch).
  return { valid: isSolo && n >= 1, missing: n < 1 ? { key: 'soloMin' } : null };
}
