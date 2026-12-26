// native/app/src/lib/rosterLimits.ts
// Native N6a (#1854): hvor mange spillere et format tar, og hvordan de deles
// i lag.
//
// **Hvorfor taket må stå i appen.** `fitsPlayerCount` (delt, ren TS) svarer på
// minstekravene og på de fleste takene — wolf, singles nøyaktig 2, best ball
// partall 2–40, skins og BBB. Men for stableford svarer den «1 og
// oppover», mens `buildGameInsertPayload` leser et begrenset antall spiller-
// slots. En spiller over det ville blitt STILLE DROPPET: runden opprettes,
// ingen feil vises, og én person mangler på startlista. Det er den ene feilen
// veiviseren ikke får gjøre.
//
// Taket her er derfor UI-ens vakt mot trunkering, ikke en ny regel. Det leses
// fra de delte hjemmene, samme tall som nettsiden: best ball og stableford-
// familien fra `lib/games/teamFormatLimits.ts` (#2148), formatene med fast
// spillertall fra `lib/games/startPlayerCount.ts` (#2222). For singles og
// greensome er tallet fast i formatet. `rosterLimits.test.ts` er koblingen
// tilbake: den kjører den DELTE byggeren med nøyaktig `maxPlayersForMode(...)`
// spillere og krever at alle overlever, og at én til IKKE gjør det.
import {
  TEAM_FORMAT_PLAYER_CAP,
  maxTeamsForSize,
  teamModePlayerCap,
} from '../../../../lib/games/teamFormatLimits';
import { START_COUNT_RANGES } from '../../../../lib/games/startPlayerCount';
import { fitsPlayerCount } from '../../../../lib/wizard/fitsPlayerCount';
import type { AppGameMode } from './appFormats';

/**
 * Høyeste spillerantall veiviseren tillater per modus.
 *
 * Kildene, én per rad (`teamFormatLimits.ts`, `startPlayerCount.ts` og
 * `lib/games/gamePayload.ts`):
 *  - stableford / modified_stableford: spillertaket på 40 (solo OG par, #2148).
 *  - singles_matchplay: nøyaktig 2 ved publisering.
 *  - best_ball: fulle par opp til taket, 20 par à nøyaktig 2 (#2148).
 *  - greensome_matchplay: 2v2, nøyaktig 4.
 *  - wolf / skins / nassau / bingo_bango_bongo / mini_cup: øvre grense i `START_COUNT_RANGES`, som
 *    publiseringen og startvakta også leser (#2222).
 */
export const MAX_PLAYERS_BY_MODE: Record<AppGameMode, number> = {
  stableford: TEAM_FORMAT_PLAYER_CAP,
  modified_stableford: TEAM_FORMAT_PLAYER_CAP,
  singles_matchplay: 2,
  best_ball: teamModePlayerCap('best_ball', 2) ?? TEAM_FORMAT_PLAYER_CAP,
  greensome_matchplay: 4,
  wolf: START_COUNT_RANGES.wolf.max,
  bingo_bango_bongo: START_COUNT_RANGES.bingo_bango_bongo.max,
  skins: START_COUNT_RANGES.skins.max,
  nassau: START_COUNT_RANGES.nassau.max,
  mini_cup: START_COUNT_RANGES.mini_cup.max,
  // #2753 D3: slagspill har spillertaket på 40, Patsome fulle par opp til taket.
  solo_strokeplay: TEAM_FORMAT_PLAYER_CAP,
  patsome: teamModePlayerCap('patsome', 2) ?? TEAM_FORMAT_PLAYER_CAP,
  // #2753 D3b: taket uten kjent lagstørrelse. Med lagstørrelsen leser
  // `maxPlayersForMode` nettets `teamModePlayerCap` (39 med tremannslag).
  texas_scramble: TEAM_FORMAT_PLAYER_CAP,
  ambrose: TEAM_FORMAT_PLAYER_CAP,
  florida_scramble: TEAM_FORMAT_PLAYER_CAP,
  shamble: TEAM_FORMAT_PLAYER_CAP,
  mixed_round: START_COUNT_RANGES.mixed_round.max,
};

/** Formatene der taket følger lagstørrelsen arrangøren velger (#2753 D3b). */
const TEAM_SIZED_MODES = new Set<AppGameMode>(['texas_scramble', 'ambrose', 'florida_scramble', 'shamble']);

/**
 * Høyeste spillerantall for modusen. For scramble-familien og shamble følger
 * taket lagstørrelsen, som på nettet (`teamModePlayerCap`): 13 tremannslag gir
 * 39, ikke 40, ellers ville den førtiende spilleren gitt et lag på én.
 */
export function maxPlayersForMode(mode: AppGameMode, teamSize?: number | null): number {
  if (teamSize != null && TEAM_SIZED_MODES.has(mode)) {
    return teamModePlayerCap(mode, teamSize) ?? MAX_PLAYERS_BY_MODE[mode];
  }
  return MAX_PLAYERS_BY_MODE[mode];
}

/**
 * Hvilke spillerantall formatet faktisk kan spilles med, stigende.
 *
 * Utledet fra `fitsPlayerCount` og ikke skrevet ned på nytt — best ball er
 * partall 2–40, og den regelen skal bare finnes ett sted. Taket over kutter
 * halen der den delte funksjonen er permissiv.
 */
export function playerCountsForMode(mode: AppGameMode): number[] {
  const counts: number[] = [];
  for (let n = 1; n <= maxPlayersForMode(mode); n++) {
    if (fitsPlayerCount(mode, n)) counts.push(n);
  }
  return counts;
}

/** Passer dette antallet spillere formatet? Delt regel + appens tak. */
export function rosterFitsMode(mode: AppGameMode, playerCount: number): boolean {
  return playerCount <= maxPlayersForMode(mode) && fitsPlayerCount(mode, playerCount);
}

/**
 * Antallene som én lesbar frase: «2 spillere», «3–5 spillere»,
 * «2–40 spillere, partall». En jevn partall-rekke skrives som et spenn, ellers
 * ville best ball med 40 blitt tjue tall på rad (#2148).
 */
export function describePlayerCounts(mode: AppGameMode): string {
  const counts = playerCountsForMode(mode);
  if (counts.length === 0) return 'Ingen spillerantall passer';
  if (counts.length === 1) return `${counts[0]} spillere`;

  const contiguous = counts.every((n, i) => i === 0 || n === counts[i - 1]! + 1);
  if (contiguous) return `${counts[0]}–${counts[counts.length - 1]} spillere`;

  const evenStep =
    counts.length > 2 &&
    counts.every((n, i) => n % 2 === 0 && (i === 0 || n === counts[i - 1]! + 2));
  if (evenStep) return `${counts[0]}–${counts[counts.length - 1]} spillere, partall`;

  const head = counts.slice(0, -1).join(', ');
  return `${head} eller ${counts[counts.length - 1]} spillere`;
}

/** Hvordan lag-tildelingen ser ut for en modus som har en. */
export interface TeamLayout {
  /**
   * Høyeste lag/side arrangøren kan velge. For lag er det taket (20 par);
   * hvor mange knapper som faktisk vises, avgjør `PlayersStep` med
   * `teamGridSize` ut fra antall valgte (#2148).
   */
  slots: number;
  /**
   * Hva de heter i spillet. Matchplay og greensome spilles mellom to SIDER;
   * best ball og par-stableford mellom LAG. Ordet er ikke pynt — «side 3»
   * finnes ikke i en match.
   */
  noun: 'lag' | 'side';
  /**
   * Spillere per lag (#2753): når et lag er fullt, står lagknappen grå for de
   * andre. 2 for par-formatene, lagstørrelsen for scramble-familien og shamble.
   * Sider har ingen sperre.
   */
  size: number;
}

/**
 * Lag-oppsettet for modusen, eller `null` når den spilles individuelt.
 *
 * `parStableford` er par-varianten av (modified) stableford — den har ingen
 * egen slug, bare `stableford_team_size = 2`, og er den ene lag-modusen som
 * ikke kan leses ut av `usesTeamAssignment` alene.
 *
 * Tallene speiler validatorene: best ball og par-stableford tar opptil
 * `maxTeamsForSize(2)` par (20, lest fra `teamFormatLimits`, #2148), matchplay
 * og greensome strengt side 1–2.
 */
export function teamLayoutFor(
  mode: AppGameMode,
  parStableford: boolean,
  teamSize = 2,
): TeamLayout | null {
  if (mode === 'best_ball') return { slots: maxTeamsForSize(2), noun: 'lag', size: 2 };
  if (mode === 'singles_matchplay') return { slots: 2, noun: 'side', size: 1 };
  if (mode === 'greensome_matchplay') return { slots: 2, noun: 'side', size: 2 };
  if (mode === 'patsome') return { slots: maxTeamsForSize(2), noun: 'lag', size: 2 };
  if (
    mode === 'texas_scramble' ||
    mode === 'ambrose' ||
    mode === 'florida_scramble' ||
    mode === 'shamble'
  ) {
    return { slots: maxTeamsForSize(teamSize), noun: 'lag', size: teamSize };
  }
  if (parStableford) return { slots: maxTeamsForSize(2), noun: 'lag', size: 2 };
  return null;
}
