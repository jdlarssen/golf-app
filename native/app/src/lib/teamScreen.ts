// native/app/src/lib/teamScreen.ts
// #3097 PR 5: lagskjermen i «Nytt spill» (nettets `skjerm=lag`, artboardene
// `Nyttspill-4-lag` og `-4-sider`) som ren logikk, uten React.
//
// **Ingen regel bor her.** Hvilke deler skjermen viser og hvilke lagstørrelser
// «Trekk tilfeldig» og «Jevne lag» fyller, står i
// `lib/wizard/teamsScreenRules.ts`, som nettets `useGameFormState` leser. Selve
// fordelingen er `balancedTeams`, rutenettet `teamGridShape`, flighten
// `defaultFlightForTeam` og starttidene `startGroupsOf`. Fila her oversetter
// appens utkast til de delte funksjonenes inndata og gjør trykkene om til nye
// lag, slik nettets hook gjør (`assignPlayerToSlot`, `swapPlayerTeams`,
// `assignPlayerToSide`).
//
// Kriterium 18: «Jevne lag» gir samme lag som nettet for de samme spillerne.
// Det holder fordi begge kjører `balanceTeamSizes` + `balancedTeams` på samme
// inndata: id, fullt navn (nettets `p.name`) og indeks, `null` for en som ikke
// har fullført profilen. `teamScreen.test.ts` låser det.
import {
  balancedTeams,
  teamHcpValues,
  type BalancePlayer,
  type TeamHcp,
} from '../../../../lib/games/balancedTeams';
import { DEFAULT_SHAMBLE_SETUP } from '../../../../lib/games/formatSetupDefaults';
import {
  DEFAULT_TEE_INTERVAL_MINUTES,
  startGroupsOf,
  startTimesAllowed,
  type StartGroup,
} from '../../../../lib/games/flightTeeTimes';
import {
  allowedTeamSizes,
  defaultFlightForTeam,
  splitIntoTeams,
  teamGridShape,
  teamNumberRange,
  teamRosterBalance,
} from '../../../../lib/games/teamFormatLimits';
import {
  balanceTeamSizes,
  drawsRandomTeams,
  randomDrawSizes,
  teamsAssignmentParts,
  type TeamsScreenFormat,
} from '../../../../lib/wizard/teamsScreenRules';
import type { AppGameMode } from './appFormats';
import { teamLayoutFor } from './rosterLimits';
import {
  draftRosterRows,
  effectiveTeamSize,
  isParStableford,
  type GameDraft,
  type ModeSetup,
} from './wizardPayload';

/** Det skjermen vet om én valgt spiller. */
export interface TeamPick {
  userId: string;
  teamNumber: number | null;
  flightNumber?: number | null;
}

/** Nettets flagg for formatet (`useGameFormState`), lest fra appens modus og oppsett. */
export function teamsFormatFor(mode: AppGameMode, setup: ModeSetup | undefined): TeamsScreenFormat {
  const parStableford = isParStableford(mode, setup);
  const layout = teamLayoutFor(mode, parStableford, effectiveTeamSize(mode, setup));
  const teamSize = layout?.size ?? 1;
  return {
    isMatchplay: mode === 'singles_matchplay',
    requiresTeams: teamSize >= 2,
    isBestBall: mode === 'best_ball',
    isParStableford: parStableford,
    isPatsome: mode === 'patsome',
    isTeamMatchplay: mode === 'greensome_matchplay',
    isTexas: mode === 'texas_scramble',
    isAmbrose: mode === 'ambrose',
    isFlorida: mode === 'florida_scramble',
    isShamble: mode === 'shamble',
    teamSize,
  };
}

/**
 * Lagstørrelsene et lag kan ha, som nettets `teamSizesAllowed`. Champagne teller
 * de N beste, så et lag må ha minst N; ellers teller shamble 2.
 */
export function allowedSizesFor(mode: AppGameMode, setup: ModeSetup | undefined, teamSize: number) {
  return allowedTeamSizes(mode, teamSize, shambleCountFor(setup));
}

/** Champagnes «N beste», ellers 2, som nettets `effectiveShambleCount`. */
export function shambleCountFor(setup: ModeSetup | undefined): number {
  const variant = setup?.shambleVariant ?? DEFAULT_SHAMBLE_SETUP.variant;
  return variant === 'champagne' ? (setup?.shambleCount ?? DEFAULT_SHAMBLE_SETUP.count) : 2;
}

/** Lag-nummer → spillerne på laget, i rekkefølgen de ble valgt. */
export function playersByTeam(picks: readonly TeamPick[]): Map<number, string[]> {
  const byTeam = new Map<number, string[]>();
  for (const p of picks) {
    if (p.teamNumber === null) continue;
    byTeam.set(p.teamNumber, [...(byTeam.get(p.teamNumber) ?? []), p.userId]);
  }
  return byTeam;
}

/**
 * Best ball: alle står på et fullt par, og antallet går opp i par. Nettets
 * `teamsComplete` (`validateTeamSizeFormat` med lagstørrelse 2 og
 * `pairCountSplits`), satt sammen av de samme delte reglene.
 */
export function pairsComplete(mode: AppGameMode, picks: readonly TeamPick[]): boolean {
  const pairs = allowedTeamSizes(mode, 2);
  const counts = [...playersByTeam(picks).values()].map((ids) => ids.length);
  const { allAllowed, hasFullTeam } = teamRosterBalance(counts, 2, pairs);
  return (
    picks.length >= 2 &&
    picks.every((p) => p.teamNumber !== null) &&
    allAllowed &&
    hasFullTeam &&
    splitIntoTeams(picks.length, 2, pairs) !== null
  );
}

export interface TeamScreenModel {
  format: TeamsScreenFormat;
  parts: ReturnType<typeof teamsAssignmentParts>;
  /** Kortene: lag 1…N, og plassene per kort. Sider er alltid to à én. */
  teams: number[];
  slotsPerTeam: number;
  /** Et lag kan ha én spiller mindre enn lagstørrelsen (`allowedTeamSizes`). */
  shortTeamAllowed: boolean;
  /** Sidekort (singles og lag-matchplay) i stedet for lagkort. */
  cardsAreSides: boolean;
  byTeam: Map<number, string[]>;
  unassigned: string[];
  showDrawButtons: boolean;
  showBalanceOnly: boolean;
  canDrawRandom: boolean;
  canBalance: boolean;
  /** Lagene er akkurat det «Jevne lag» ga: linja forklarer fordelingen. */
  isBalancedLayout: boolean;
  teamHcp: TeamHcp;
  /** Best ball: flightene arrangøren kan velge mellom. */
  flightOptions: number[];
}

/**
 * Hele skjermen for utkastet. `balance` er spillerne som `balancedTeams` vil ha
 * dem, i valgt rekkefølge.
 */
export function teamScreenModel({
  mode,
  setup,
  picks,
  balance,
}: {
  mode: AppGameMode;
  setup: ModeSetup | undefined;
  picks: readonly TeamPick[];
  balance: readonly BalancePlayer[];
}): TeamScreenModel {
  const format = teamsFormatFor(mode, setup);
  const n = picks.length;
  const ids = picks.map((p) => p.userId);
  const byTeam = playersByTeam(picks);
  const parts = teamsAssignmentParts({
    ...format,
    selectedPlayerIds: ids,
    teamsComplete: format.isBestBall && pairsComplete(mode, picks),
  });
  const highest = Math.max(0, ...byTeam.keys());
  const shape = teamGridShape(mode, format.teamSize, n, highest);
  const allowed = allowedSizesFor(mode, setup, format.teamSize);
  const drawSizes = randomDrawSizes(format, n, allowed);
  const balanceSizes = balanceTeamSizes(format, n, allowed);
  const canBalance = balanceSizes !== null && balance.some((p) => p.hcpIndex !== null);
  const dealt = canBalance && balanceSizes ? balancedTeams(balance, balanceSizes) : null;
  const teamOf = Object.fromEntries(
    picks.flatMap((p) => (p.teamNumber === null ? [] : [[p.userId, p.teamNumber] as const])),
  );
  const highestFlight = Math.max(
    0,
    ...picks.map((p) => (p.teamNumber === null ? 0 : (p.flightNumber ?? 0))),
  );
  return {
    format,
    parts,
    teams: format.isMatchplay ? [1, 2] : teamNumberRange(shape.teamCount),
    slotsPerTeam: format.isMatchplay ? 1 : shape.slotsPerTeam,
    shortTeamAllowed: allowed.has(format.teamSize - 1),
    cardsAreSides: format.isMatchplay || format.isTeamMatchplay,
    byTeam,
    unassigned: picks.filter((p) => p.teamNumber === null).map((p) => p.userId),
    showDrawButtons: drawsRandomTeams(format),
    showBalanceOnly: format.isPatsome || format.isTeamMatchplay,
    canDrawRandom: drawSizes !== null,
    canBalance,
    isBalancedLayout: dealt !== null && ids.every((id) => teamOf[id] === dealt.teamOf[id]),
    teamHcp: teamHcpValues(teamOf, balance),
    flightOptions: teamNumberRange(Math.max(1, Math.ceil(highest / 2), highestFlight)),
  };
}

/** Det fordelingen trenger om én person: navnet, indeksen og om profilen er fullført. */
export interface BalanceSource {
  name: string | null;
  hcpIndex: number | null;
  pending: boolean;
}

/**
 * Spillerne som `balancedTeams` vil ha dem, med nettets regel
 * (`useGameFormState`): fullt navn til likhetsbruddet, og ingen indeks for en som
 * ikke har fullført profilen (de står med 54,0, ikke et ekte tall).
 */
export function balancePlayersOf(
  picks: readonly TeamPick[],
  person: (userId: string) => BalanceSource | null,
): BalancePlayer[] {
  return picks.map((p) => {
    const who = person(p.userId);
    return {
      id: p.userId,
      name: who?.name ?? '',
      hcpIndex: who && !who.pending ? who.hcpIndex : null,
    };
  });
}

/** Lag og flight for alle, som `drawRandomTeams`/`drawBalancedTeams` på nettet. */
export type Assignment = Record<string, { team: number; flight: number }>;

function withDefaultFlights(teamOf: Record<string, number>): Assignment {
  return Object.fromEntries(
    Object.entries(teamOf).map(([id, team]) => [id, { team, flight: defaultFlightForTeam(team) }]),
  );
}

/** «Jevne lag»: nettets fordeling for de samme spillerne, eller `null` når knappen er av. */
export function balancedAssignment(
  mode: AppGameMode,
  setup: ModeSetup | undefined,
  balance: readonly BalancePlayer[],
): Assignment | null {
  const format = teamsFormatFor(mode, setup);
  const sizes = balanceTeamSizes(format, balance.length, allowedSizesFor(mode, setup, format.teamSize));
  if (sizes === null || !balance.some((p) => p.hcpIndex !== null)) return null;
  return withDefaultFlights(balancedTeams(balance, sizes).teamOf);
}

/**
 * «Trekk tilfeldig»: stokk og del i lagene `randomDrawSizes` gir. `random` er
 * `Math.random` i appen (nettet bruker `crypto.getRandomValues`, som Hermes ikke
 * har uten en ekstra modul); en test sender sin egen.
 */
export function randomAssignment(
  mode: AppGameMode,
  setup: ModeSetup | undefined,
  ids: readonly string[],
  random: () => number = Math.random,
): Assignment | null {
  const format = teamsFormatFor(mode, setup);
  const sizes = randomDrawSizes(format, ids.length, allowedSizesFor(mode, setup, format.teamSize));
  if (sizes === null) return null;
  const shuffled = [...ids];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const teamOf: Record<string, number> = {};
  let next = 0;
  sizes.forEach((size, index) => {
    for (let seat = 0; seat < size; seat++) teamOf[shuffled[next++]!] = index + 1;
  });
  return withDefaultFlights(teamOf);
}

/** Bruk en fordeling på lista. Spillere utenfor den står uten lag. */
export function applyAssignment<T extends TeamPick>(picks: readonly T[], assignment: Assignment): T[] {
  return picks.map((p) => {
    const a = assignment[p.userId];
    return { ...p, teamNumber: a?.team ?? null, flightNumber: a?.flight ?? null };
  });
}

/** «Tøm lag». */
export function clearTeams<T extends TeamPick>(picks: readonly T[]): T[] {
  return picks.map((p) => ({ ...p, teamNumber: null, flightNumber: null }));
}

/** Flytt spilleren til et lag med plass. Flighten går til lagets standard (`assignPlayerToSlot`). */
export function moveToTeam<T extends TeamPick>(picks: readonly T[], id: string, team: number): T[] {
  return picks.map((p) =>
    p.userId === id ? { ...p, teamNumber: team, flightNumber: defaultFlightForTeam(team) } : p,
  );
}

/** To spillere på hvert sitt lag bytter plass (`swapPlayerTeams`). */
export function swapTeams<T extends TeamPick>(picks: readonly T[], a: string, b: string): T[] {
  const teamA = picks.find((p) => p.userId === a)?.teamNumber ?? null;
  const teamB = picks.find((p) => p.userId === b)?.teamNumber ?? null;
  if (teamA === null || teamB === null) return [...picks];
  return picks.map((p) =>
    p.userId === a
      ? { ...p, teamNumber: teamB, flightNumber: defaultFlightForTeam(teamB) }
      : p.userId === b
        ? { ...p, teamNumber: teamA, flightNumber: defaultFlightForTeam(teamA) }
        : p,
  );
}

/**
 * Singles matchplay: siden tar spilleren. Kom spilleren fra den andre siden, går
 * den som sto her dit; ellers står den uten side (`assignPlayerToSide`).
 */
export function moveToSide<T extends TeamPick>(picks: readonly T[], id: string, side: 1 | 2): T[] {
  const other: 1 | 2 = side === 1 ? 2 : 1;
  const current = picks.find((p) => p.teamNumber === side && p.userId !== id)?.userId ?? null;
  const fromOther = picks.find((p) => p.userId === id)?.teamNumber === other;
  return picks.map((p) => {
    if (p.userId === id) return { ...p, teamNumber: side, flightNumber: side };
    if (p.userId === current) {
      return fromOther
        ? { ...p, teamNumber: other, flightNumber: other }
        : { ...p, teamNumber: null, flightNumber: null };
    }
    return p;
  });
}

/** Best ball: velg flight for én spiller. */
export function setFlight<T extends TeamPick>(picks: readonly T[], id: string, flight: number): T[] {
  return picks.map((p) => (p.userId === id ? { ...p, flightNumber: flight } : p));
}

/**
 * Starttidene per flight (#2451), lest fra radene payloaden sender, som nettets
 * `startGroups`. Tom liste når runden går ut samlet, når formatet ikke har
 * starttider, eller med «Nå» (ingen tee-off ennå gir bare minuttene).
 */
export function startGroupsForDraft(draft: GameDraft): StartGroup[] {
  if (!startTimesAllowed(draft.gameMode, { tournamentId: null })) return [];
  return startGroupsOf({
    game_mode: draft.gameMode,
    team_size: teamsFormatFor(draft.gameMode, draft.setup).teamSize,
    scheduled_tee_off_at: draft.teeOffNow ? null : draft.teeOffAt,
    // Utelatt = 10, det samme payloaden lagrer (`draftToFormData`).
    tee_interval_minutes: draft.teeIntervalMinutes ?? DEFAULT_TEE_INTERVAL_MINUTES,
    players: draftRosterRows(draft).map((row) => ({ ...row, withdrawn_at: null })),
  });
}
