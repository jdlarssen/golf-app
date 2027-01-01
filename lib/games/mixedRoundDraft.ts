// #3209: the setup of Byttelag while the organiser makes it. The rules of the
// screens live here, with no words and no React: which holes still lack a game,
// what a new part starts as, what a change resets, and what happens to the parts
// around one that is saved.
import { FOUR_SEAT_PAIRINGS, type FourSeatPairing } from './fourSeats';
import {
  MIXED_ROUND_DEFAULTS,
  MIXED_ROUND_HOLES,
  MIXED_ROUND_READY_SETUPS,
  type MixedRoundConfig,
  type MixedRoundGame,
  type MixedRoundPart,
  type MixedRoundPer,
} from './mixedRound';

export const MIXED_ROUND_TEMPLATES = ['nine_nine', 'six_six_six', 'three_by_six', 'own'] as const;
export type MixedRoundTemplate = (typeof MIXED_ROUND_TEMPLATES)[number];

/** Holes without a game are worked out from `parts`, never stored. */
export type MixedRoundDraft = Pick<MixedRoundConfig, 'scoring' | 'allowance' | 'withdrawal' | 'parts'> & {
  template: MixedRoundTemplate;
};

/** The first hole and the last, both included. */
export type HoleStretch = { from: number; to: number };
export type MixedRoundTie = 'none' | 'half' | 'carry';

/** The last hole of every part but the final one, on each card with a fixed shape. */
const BORDERS: Record<Exclude<MixedRoundTemplate, 'own'>, number[]> = {
  nine_nine: [9],
  six_six_six: [6, 12],
  three_by_six: [3, 6, 9, 12, 15],
};

/** A new choice of card. The handicap and the rule for withdrawals follow from the last one. */
export function draftForTemplate(
  template: MixedRoundTemplate,
  rules: Pick<MixedRoundDraft, 'scoring' | 'allowance' | 'withdrawal'> = MIXED_ROUND_DEFAULTS,
): MixedRoundDraft {
  const { scoring, allowance, withdrawal } = rules;
  const ready = template === 'six_six_six' || template === 'three_by_six';
  return {
    template,
    scoring,
    allowance,
    withdrawal,
    parts: ready ? MIXED_ROUND_READY_SETUPS[template].parts : [],
  };
}

/** The holes without a game. In 9 + 9 the two halves are always two stretches. */
export function emptyStretches({ template, parts }: Pick<MixedRoundDraft, 'template' | 'parts'>): HoleStretch[] {
  return stretchesOf(parts, false, template === 'nine_nine' ? 10 : null);
}

/** The holes that have a game. Neighbours are one stretch, whatever they play. */
export const filledStretches = (parts: readonly MixedRoundPart[]): HoleStretch[] => stretchesOf(parts, true, null);

/** `breakAt`: a new stretch always starts on this hole. */
function stretchesOf(parts: readonly MixedRoundPart[], filled: boolean, breakAt: number | null): HoleStretch[] {
  const stretches: HoleStretch[] = [];
  for (let hole = 1; hole <= MIXED_ROUND_HOLES; hole += 1) {
    if (parts.some((part) => part.from <= hole && hole <= part.to) !== filled) continue;
    const last = stretches.at(-1);
    if (last?.to === hole - 1 && hole !== breakAt) last.to = hole;
    else stretches.push({ from: hole, to: hole });
  }
  return stretches;
}

/** The holes marked on the page. `open`: the first is tapped, and the last is still to come. */
export type HoleMark = HoleStretch & { open?: boolean };

/** One tap marks a hole, the next makes the stretch, also backwards, and a third starts over. */
export const markHole = (mark: HoleMark | null, hole: number): HoleMark =>
  mark?.open
    ? { from: Math.min(mark.from, hole), to: Math.max(mark.to, hole), open: false }
    : { from: hole, to: hole, open: true };

export const isDraftReady = (draft: MixedRoundDraft): boolean => emptyStretches(draft).length === 0;

const holesIn = ({ from, to }: HoleStretch) => to - from + 1;

/** The teams of the nearest best ball before these holes and after them, also when it has some of them. */
function teamsAround(parts: readonly MixedRoundPart[], { from, to }: HoleStretch): FourSeatPairing[] {
  const before = parts.filter((part) => part.game === 'best_ball' && part.from < from).at(-1);
  const after = parts.find((part) => part.game === 'best_ball' && part.to > to);
  return [before, after].flatMap((part) => (part && 'pairing' in part ? [part.pairing] : []));
}

/** The split used on the fewest holes in the other parts, without those in `avoid` (two at most). Level: the first one. */
function suggestPairing(others: readonly MixedRoundPart[], avoid: readonly FourSeatPairing[]): FourSeatPairing {
  const used = (pairing: FourSeatPairing) =>
    others.reduce((sum, part) => sum + ('pairing' in part && part.pairing === pairing ? holesIn(part) : 0), 0);
  return FOUR_SEAT_PAIRINGS.filter((pairing) => !avoid.includes(pairing)).reduce((best, pairing) =>
    used(pairing) < used(best) ? pairing : best,
  );
}

/** What can happen on a level hole or in a level part. Best ball has no choice. */
export function tieChoices({ game, per, from, to }: MixedRoundPart): readonly MixedRoundTie[] {
  if (game === 'best_ball') return [];
  return game === 'all' && per === 'hole' && to > from ? ['none', 'half', 'carry'] : ['none', 'half'];
}

export type MixedRoundPartChange = Partial<
  HoleStretch & { game: MixedRoundGame; per: MixedRoundPer; points: number; pairing: FourSeatPairing; tie: MixedRoundTie }
>;

/**
 * The part with one choice changed. Only what no longer fits is reset, and the
 * part is built anew, since the reader refuses a key the game does not have.
 * `others` are the parts the suggestion for new pairs looks at, in the order of the holes.
 */
export function changePart(
  part: MixedRoundPart,
  change: MixedRoundPartChange,
  others: readonly MixedRoundPart[],
): MixedRoundPart {
  const { from, to, game, points } = { ...part, ...change };
  const per = from === to ? 'hole' : (change.per ?? part.per);
  const base = { from, to, per, points };
  // A part that becomes best ball keeps its pairs only when the nearest best balls have others.
  const taken = game === 'best_ball' && part.game !== 'best_ball' ? teamsAround(others, base) : [];
  const kept = 'pairing' in part && !taken.includes(part.pairing) ? part.pairing : null;
  const pairing = change.pairing ?? kept ?? suggestPairing(others, taken);
  if (game === 'best_ball') return { ...base, game, pairing };
  const tie = change.tie ?? ('tie' in part ? part.tie : 'none');
  if (game === 'singles') return { ...base, game, pairing, tie: tie === 'half' ? 'half' : 'none' };
  const all: MixedRoundPart = { ...base, game, tie };
  return tieChoices(all).includes(tie) ? all : { ...all, tie: 'none' };
}

/** A part nobody has touched: points on every hole, 1 point, and nothing for a level hole. */
export function newPart(
  game: MixedRoundGame,
  { from, to }: HoleStretch,
  others: readonly MixedRoundPart[],
): MixedRoundPart {
  return changePart({ from, to, game: 'all', per: 'hole', tie: 'none', points: 1 }, { game }, others);
}

const byHole = (parts: readonly MixedRoundPart[]) => [...parts].sort((a, b) => a.from - b.from);

/**
 * The parts with one saved among them. It takes all its holes, and every part
 * that loses some keeps the rest on each side with the rules it had, the one it
 * was made from as well. Two alike next to each other stay two. Only the teams of
 * a rest can change: never the same as in the nearest best ball.
 */
export function putPart(parts: readonly MixedRoundPart[], saved: MixedRoundPart): MixedRoundPart[] {
  const isCut = (part: MixedRoundPart) => part.to >= saved.from && part.from <= saved.to;
  const rests = parts.filter(isCut).flatMap((part) => {
    const sides: HoleStretch[] = [
      { from: part.from, to: saved.from - 1 },
      { from: saved.to + 1, to: part.to },
    ];
    return sides.filter((side) => holesIn(side) > 0).map((side) => changePart(part, side, []));
  });
  return rests.reduce(
    (placed, rest) => {
      const taken = teamsAround(placed, rest);
      const same = rest.game === 'best_ball' && taken.includes(rest.pairing);
      return byHole([...placed, same ? { ...rest, pairing: suggestPairing(placed, taken) } : rest]);
    },
    byHole([...parts.filter((part) => !isCut(part)), saved]),
  );
}

/** «Bland lagene»: every split moves one step on, so each pair is a team on as many holes as before. */
export function shuffleTeams(parts: readonly MixedRoundPart[]): MixedRoundPart[] {
  const next = (pairing: FourSeatPairing) =>
    FOUR_SEAT_PAIRINGS[(FOUR_SEAT_PAIRINGS.indexOf(pairing) + 1) % FOUR_SEAT_PAIRINGS.length];
  return parts.map((part) => ('pairing' in part ? { ...part, pairing: next(part.pairing) } : part));
}

/** The name follows where the parts end, never the card that was pressed. */
export function draftName(draft: Pick<MixedRoundDraft, 'template' | 'parts'>): MixedRoundTemplate {
  const borders = [...draft.parts, ...emptyStretches(draft)]
    .map(({ to }) => to)
    .filter((to) => to < MIXED_ROUND_HOLES)
    .sort((a, b) => a - b)
    .join();
  return MIXED_ROUND_TEMPLATES.find((name) => name !== 'own' && BORDERS[name].join() === borders) ?? 'own';
}

export type MixedRoundFact = { kind: 'every_pair'; holes: number } | { kind: 'one_switch' } | { kind: 'first_nine' };

/** What is true of the teams over the whole round, or `null` when there is nothing to say. */
export function draftFact(draft: MixedRoundDraft): MixedRoundFact | null {
  if (!isDraftReady(draft)) return null;
  const teams = Array.from({ length: MIXED_ROUND_HOLES }, (_, i) => {
    const part = draft.parts.find(({ from, to }) => from <= i + 1 && i + 1 <= to);
    return part?.game === 'best_ball' ? part.pairing : null;
  });
  const [first, ...rest] = FOUR_SEAT_PAIRINGS.map((pairing) => teams.filter((t) => t === pairing).length);
  if (first > 0 && rest.every((holes) => holes === first)) return { kind: 'every_pair', holes: first };
  const switches = teams.filter((team, i) => i > 0 && team !== teams[i - 1]).length;
  if (!teams.includes(null) && switches === 1) return { kind: 'one_switch' };
  if (teams.every((team, i) => (team !== null) === i < 9)) return { kind: 'first_nine' };
  return null;
}
