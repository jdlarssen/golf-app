// #2262: hodet på scorekortet — «Byneset North · Gul tee · Stableford ·
// banehandicap 15» (#2385: som designet, uten kjønn).
//
// Handicapdelen viser tallet NETTO- og POENG-raden faktisk er regnet med, ikke
// alltid banehandicapen. I fourball med 85 % er slagene fordelt fra 17, ikke
// 20, og da ville «banehandicap 20» i hodet motsagt radene under. Tallene
// kommer derfor fra de samme stedene som radene: `playerStrokeHandicapFor`
// (vanlige kort) og `teamHandicapFor` (scramble-lagkort).
import { frozenIsPlayingHandicap } from '../../../../lib/games/hcpAllowance';
import { fromSignedHcp } from '../../../../lib/handicap/sign';
import {
  isScrambleFamily,
  MODE_LABELS,
  type GameMode,
} from '../../../../lib/scoring/modes/types';
import type { BundleGame, BundlePlayer } from '../data/gameBundle';
import { effectiveTee } from './effectiveTee';
import { ROUND_MATCH_TEXT } from './roundMatchesCopy';
import { playerStrokeHandicapFor } from './scoringContext';

/**
 * Ordene i toppen av scorekortet (#2385): kickeren i navigatorens header og
 * skjermens navn for systemet.
 */
export const SCORECARD_TEXT = {
  kicker: 'Mitt scorekort',
  screenTitle: 'Scorekort',
} as const;

/** Kickeren på et lagkort: «Lagets scorekort · Lag 2», eller uten laget. */
export function teamScorecardKicker(teamLabel: string | null | undefined): string {
  return `Lagets scorekort${teamLabel ? ` · ${teamLabel}` : ''}`;
}

export type HandicapPart = { kind: 'course' | 'playing' | 'team'; value: number };

/**
 * Handicapdelen av hodet, eller `null` når hodet ikke skal ha noen:
 * reveal-spill som pågår (handicapen er en del av det reveal holder tilbake),
 * ukjent handicap eller config, og lagkort i alternate shot, der slagene per
 * hull er en forskjell mellom sidene og ikke ett tall.
 */
export function scorecardHandicapPart(opts: {
  game: Pick<BundleGame, 'gameMode' | 'modeConfig' | 'hcpAllowancePct' | 'hcpMaxStrokes'>;
  courseHandicap: number | null;
  /** #2997: det urundede banehandicapet starten frøs, eller null. */
  rawCourseHandicap?: number | null;
  /** Kortet viser lagets rader (formatet deler én ball). */
  teamMode: boolean;
  /** Lagets handicap fra motoren (`teamHandicapFor`), eller `null`. */
  teamHandicap: number | null;
  revealActive: boolean;
}): HandicapPart | null {
  if (opts.revealActive) return null;
  if (opts.teamMode) {
    if (!isScrambleFamily(opts.game.gameMode as GameMode) || opts.teamHandicap == null) {
      return null;
    }
    return { kind: 'team', value: opts.teamHandicap };
  }
  if (opts.courseHandicap == null) return null;
  const playing = playerStrokeHandicapFor(
    opts.game,
    opts.courseHandicap,
    opts.rawCourseHandicap,
  );
  if (playing == null) return null;
  // #2712: the frozen course handicap already carries the game's share and cap
  // (`recomputeCourseHandicap`), so under 100 %, or at the cap, the stored
  // number is the playing handicap: «spillehandicap 8», not «banehandicap 8»
  // for a course handicap of 10 in a league at 75 %.
  const reduced = frozenIsPlayingHandicap(
    opts.game.gameMode,
    opts.game.hcpAllowancePct,
    opts.game.hcpMaxStrokes,
    opts.courseHandicap,
  );
  return playing === opts.courseHandicap && !reduced
    ? { kind: 'course', value: opts.courseHandicap }
    : { kind: 'playing', value: playing };
}

const PART_LABELS: Record<HandicapPart['kind'], string> = {
  course: 'banehandicap',
  playing: 'spillehandicap',
  team: 'lagshandicap',
};

/**
 * «banehandicap 15». Pluss-handicap er lagret negativt og vises «+2», som i
 * Golfbox. Fortegnsregelen har ett hjem (`lib/handicap/sign.ts`); `Intl` går
 * vi utenom, fordi Hermes mangler dataene.
 */
export function handicapPartText(part: HandicapPart): string {
  const { magnitude, isPlus } = fromSignedHcp(part.value);
  return `${PART_LABELS[part.kind]} ${isPlus ? '+' : ''}${magnitude}`;
}

/**
 * Linja under spillnavnet, som designet: «Byneset North · Gul tee ·
 * Stableford · banehandicap 15» (#2385, uten kjønn i parentes). Det som
 * mangler, hoppes over.
 *
 * #3105: teen er kortets eiers egen (`owner`), ikke rundens. `teeBoxName` er
 * rundens tee, som står når eieren ikke har en egen.
 */
export function scorecardHeaderLine(opts: {
  courseName: string | null;
  teeBoxName: string | null;
  /** Spilleren kortet tilhører. Uten: rundens tee. */
  owner?: Pick<BundlePlayer, 'teeBoxId' | 'teeBoxName' | 'teeRatings'> | null;
  gameMode: string;
  /** #3174: rundekortet er lagret som slagspill, men er spillerens cuprunde. */
  roundCard?: boolean;
  handicapPart: HandicapPart | null;
}): string {
  const teeName = effectiveTee({ teeBoxName: opts.teeBoxName, teeRatings: null }, opts.owner).name;
  const tee = teeName ? `${teeName} tee` : null;
  return [
    opts.courseName,
    tee,
    opts.roundCard ? ROUND_MATCH_TEXT.roundCard : (MODE_LABELS[opts.gameMode as GameMode] ?? null),
    opts.handicapPart ? handicapPartText(opts.handicapPart) : null,
  ]
    .filter((part): part is string => Boolean(part))
    .join(' · ');
}
