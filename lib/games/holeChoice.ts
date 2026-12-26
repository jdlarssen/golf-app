/**
 * «Hull» in «Nytt spill» (#3198): which holes a round counts, as the organiser
 * chooses it. The one home of the rule for the web wizard, «Rediger spill», the
 * app's wizard and the shared payload builder (AGENTS.md trap 4).
 *
 * The organiser picks one of three named stretches. A match play round of its
 * own may use them; every other format, and every round that is part of a cup,
 * a league or a derived game, never gets the choice. The cup's split days own
 * their stretch themselves (#1441), so an edit there keeps what is stored
 * (`storedRoundHoles`).
 *
 * Best ball may hold a half in the database (`supportsHoleSegment`), because
 * the split cup day's host is one. It is not offered here: that is the
 * contract's scope, not a limit in the database.
 *
 * Relative imports only: the app imports this file from `native/app/src/`.
 */

import {
  FULL_ROUND,
  halfForRange,
  holeRangeForGame,
  isFullRound,
  rangeForSegment,
  segmentForRange,
  type HoleRange,
  type NamedSegment,
} from '../scoring/holeSegment';
import { isMatchplayFamily, supportsHoleSegment, type GameMode } from '../scoring/modes/types';
import { isStandaloneRound, type RoundLinks } from './flightTeeTimes';

/** What the organiser can choose, named as `games.hole_segment` names it. */
export type HoleChoice = NamedSegment;

/** A new round counts all 18 until the organiser picks something else. */
export const DEFAULT_HOLE_CHOICE: HoleChoice = 'full';

/** The form field that carries the choice, on the web and in the app. */
export const HOLE_CHOICE_FIELD = 'hole_choice';

/** Whether a format lets the organiser choose the holes. */
export function modeHasHoleChoice(mode: GameMode): boolean {
  return isMatchplayFamily(mode);
}

/**
 * What can be chosen on a course, in the order it is shown. A nine-hole course
 * is stored as 18 holes where 10–18 are the same nine again, so «Siste ni»
 * would be the same holes as «9 hull» and is never offered there.
 */
export function holeChoicesFor(nineHoles: boolean): readonly HoleChoice[] {
  return nineHoles ? ['front9', 'full'] : ['full', 'front9', 'back9'];
}

/**
 * The words' key for a choice, shared by the web's messages
 * (`wizard.sections.basics`) and the app's `WHERE_WHEN_TEXT`.
 */
export type HoleChoiceLabelKey =
  | 'holesAll'
  | 'holesFront'
  | 'holesBack'
  | 'holesNine'
  | 'holesEighteen';

export function holeChoiceLabelKey(choice: HoleChoice, nineHoles: boolean): HoleChoiceLabelKey {
  if (choice === 'back9') return 'holesBack';
  if (choice === 'front9') return nineHoles ? 'holesNine' : 'holesFront';
  return nineHoles ? 'holesEighteen' : 'holesAll';
}

/** The words' key for a stored round over one of the nines, null for every other stretch. */
export function roundHolesLabelKey(range: HoleRange, nineHoles: boolean): HoleChoiceLabelKey | null {
  const half = halfForRange(range);
  return half && holeChoiceLabelKey(half, nineHoles);
}

/**
 * The choice that stands after a change of format or course: all 18 for a
 * format without the choice, and all 18 when the course does not offer it
 * («Siste ni» on a nine-hole course). «Første ni» is kept across courses. While
 * no format is chosen (`mode` null) the choice waits: a new player count can
 * empty the format for a moment.
 */
export function fitHoleChoice(
  choice: HoleChoice,
  { mode, nineHoles }: { mode: GameMode | null; nineHoles: boolean },
): HoleChoice {
  if (mode !== null && !modeHasHoleChoice(mode)) return DEFAULT_HOLE_CHOICE;
  return holeChoicesFor(nineHoles).includes(choice) ? choice : DEFAULT_HOLE_CHOICE;
}

/** The posted field → a choice. Anything unknown is all 18, so a bad field never fails the CHECK. */
function parseHoleChoice(raw: unknown): HoleChoice {
  return isHoleChoice(raw) ? raw : DEFAULT_HOLE_CHOICE;
}

function isHoleChoice(raw: unknown): raw is HoleChoice {
  return raw === 'full' || raw === 'front9' || raw === 'back9';
}

/**
 * Who decides the holes of a round being saved: the organiser (`choice` is what
 * stands until they pick something else), or a stretch that is kept.
 */
export type HoleRule =
  | { kind: 'choice'; choice: HoleChoice }
  | { kind: 'fixed'; range: HoleRange };

/** A choice read back from a saved wizard draft. Storage is not trusted: null when the shape is wrong. */
export function asChosenHoles(raw: unknown): HoleRule | null {
  if (typeof raw !== 'object' || raw === null || !('kind' in raw) || !('choice' in raw)) return null;
  return raw.kind === 'choice' && isHoleChoice(raw.choice) ? { kind: 'choice', choice: raw.choice } : null;
}

/** The rule for a round being made: its own round chooses, a cup match plays all 18. */
export function newRoundHoles(links: RoundLinks): HoleRule {
  return isStandaloneRound(links)
    ? { kind: 'choice', choice: DEFAULT_HOLE_CHOICE }
    : { kind: 'fixed', range: FULL_ROUND };
}

/**
 * The rule for a stored round. A standalone round on a stretch the organiser
 * could have chosen is theirs to change. Everything else (a cup match, a league
 * round, a derived game, a stretch without a name, a best ball on a half) keeps
 * what is stored.
 */
export function storedRoundHoles(
  row: { hole_from: number; hole_to: number },
  mode: GameMode,
  links: RoundLinks,
): HoleRule {
  const range = holeRangeForGame(row);
  const segment = segmentForRange(range);
  const chosenHere =
    segment !== 'range' && (modeHasHoleChoice(mode) || isFullRound(range)) && isStandaloneRound(links);
  return chosenHere ? { kind: 'choice', choice: segment } : { kind: 'fixed', range };
}

/**
 * The stretch a round in `mode` gets under `rule`. A stretch the format cannot
 * hold (`games_hole_range_modes`) is all 18.
 */
export function holeRangeUnder(rule: HoleRule, mode: GameMode | null): HoleRange {
  if (mode === null) return FULL_ROUND;
  if (rule.kind === 'choice') return modeHasHoleChoice(mode) ? rangeForSegment(rule.choice) : FULL_ROUND;
  return supportsHoleSegment(mode) ? rule.range : FULL_ROUND;
}

/**
 * The stretch a save stores, from the posted `hole_choice`. The field is only
 * read where the organiser decides; a form without it keeps the rule's choice.
 * `nineHoles` is the course, from the database (`postedNineHoles`).
 */
export function holeRangeForSave(
  raw: unknown,
  mode: GameMode,
  rule: HoleRule,
  nineHoles = false,
): HoleRange {
  if (rule.kind !== 'choice') return holeRangeUnder(rule, mode);
  const choice = raw != null ? parseHoleChoice(raw) : rule.choice;
  return holeRangeUnder({ kind: 'choice', choice: fitHoleChoice(choice, { mode, nineHoles }) }, mode);
}

/**
 * The columns for a stretch. All three, always: the INSERT trigger in 0274 fills
 * in a missing one, an UPDATE gets no such help and would break
 * `games_hole_segment_matches_range`.
 */
export function holeColumns(range: HoleRange): {
  hole_from: number;
  hole_to: number;
  hole_segment: NamedSegment | 'range';
} {
  return { hole_from: range.from, hole_to: range.to, hole_segment: segmentForRange(range) };
}
