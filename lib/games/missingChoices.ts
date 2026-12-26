import type { ModeResult } from '../scoring/modes/types';

// Which holes in a Wolf or Bingo Bango Bongo round lack the choice the points
// come from. The delivery and the finish ask about them, in the app and on the
// web, and this is the one home for the rule.
//
// It reads the engine's own hole rows, so the wolf of a hole is the one the
// scoring uses, also on the holes the standings decide. The rows are also the
// round's own holes, nothing else.
//
// Relative imports only: the app (`native/app`) reads this file too.

export type MissingChoices =
  | { kind: 'wolf'; holes: { holeNumber: number; wolfUserId: string }[] }
  | { kind: 'bingo_bango_bongo'; holes: { holeNumber: number }[] };

/**
 * The holes that lack a choice, or `null` when there is nothing to say: none
 * are missing, the format has no choices, or we do not know (`result` null).
 * The caller must pass `null` when the choices could not be read. An empty
 * list means «nobody has chosen», and that is a claim.
 *
 * A hole where nobody has strokes is left out: the question about holes
 * without strokes covers it. In Bingo Bango Bongo one or two of the three may
 * be left open on purpose, so only a hole with none of them counts.
 *
 * @param pending Holes with a choice on its way to the server. They count as made.
 */
export function missingChoices(
  result: ModeResult | null,
  scores: Iterable<{ holeNumber: number; strokes: number | null }>,
  pending: ReadonlySet<number> = new Set(),
): MissingChoices | null {
  const played = new Set<number>();
  for (const s of scores) if (s.strokes !== null) played.add(s.holeNumber);
  const asks = (holeNumber: number) => played.has(holeNumber) && !pending.has(holeNumber);

  if (result?.kind === 'wolf') {
    const holes = result.holes
      .filter((h) => h.choice === null && asks(h.holeNumber))
      .map((h) => ({ holeNumber: h.holeNumber, wolfUserId: h.wolfUserId }));
    return holes.length > 0 ? { kind: 'wolf', holes } : null;
  }
  if (result?.kind === 'bingo_bango_bongo') {
    const holes = result.holes
      .filter((h) => !h.bingoUserId && !h.bangoUserId && !h.bongoUserId && asks(h.holeNumber))
      .map((h) => ({ holeNumber: h.holeNumber }));
    return holes.length > 0 ? { kind: 'bingo_bango_bongo', holes } : null;
  }
  return null;
}

/**
 * The hole «Gå til hull N» opens. Only the wolf can make the choice, so it is the
 * first hole where `userId` is the wolf, else the first that lacks one. An earlier
 * hole without strokes comes before both.
 */
export function firstHoleToFix(
  missing: MissingChoices,
  userId: string,
  holesWithoutStrokes: readonly number[],
): number {
  const mine = missing.kind === 'wolf' ? missing.holes.find((h) => h.wolfUserId === userId) : undefined;
  return Math.min((mine ?? missing.holes[0]!).holeNumber, ...holesWithoutStrokes);
}

/** `game.missingChoices.*` in messages, and `MISSING_CHOICES_TEXT` in the app. */
export type MissingChoicesMessage =
  | { key: 'wolfNamed'; values: { holes: string; name: string } }
  | { key: 'wolf' | 'bingo'; values: { count: number; holes: string } };

/** Which text, and what goes into it. The wolf is named when it is one hole. */
export function missingChoicesMessage(
  missing: MissingChoices,
  nameOf: (userId: string) => string | null,
  formatList: (items: readonly string[]) => string,
): MissingChoicesMessage {
  const holes = formatList(missing.holes.map((h) => String(h.holeNumber)));
  if (missing.kind === 'wolf' && missing.holes.length === 1) {
    const name = nameOf(missing.holes[0]!.wolfUserId);
    if (name) return { key: 'wolfNamed', values: { holes, name } };
  }
  return { key: missing.kind === 'wolf' ? 'wolf' : 'bingo', values: { count: missing.holes.length, holes } };
}
