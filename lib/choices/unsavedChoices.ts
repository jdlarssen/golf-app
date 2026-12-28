/**
 * Choices on a hole that were not saved: Bingo Bango Bongo, Wolf, closest to
 * pin, longest drive and GIR.
 *
 * A choice goes straight to the server and never into the sync queue. When it
 * fails after the player has gone to the next hole, the card that sent it is
 * off the screen, so the failure is kept here instead: in memory, for as long as the app
 * or the tab is open. Nothing is sent again from this list; the player makes
 * the choice once more on the hole.
 *
 * Used by the web and the app. No React here: the two have a React each, so
 * the hooks live next to the components that need them.
 */

export interface UnsavedChoice {
  gameId: string;
  holeNumber: number;
  /** Which choice on the hole: `bingoUserId`, `wolf`, `closest_to_pin`, `gir:<userId>` … */
  key: string;
  /** What the player chose, for the notice: «Bingo til Nina», «Nærmest pinnen». */
  what: string;
  /** Why it was not saved, for the card on the hole. */
  error: string;
  /** A tap on one GIR ball: what it said, so the next one can say it again (`failedHit`). */
  hit?: boolean;
}

export interface ChoiceSave {
  saved(): void;
  failed(error: string): void;
}

/** The notice for one hole: a line for each choice, the same line only once. */
export interface UnsavedHole {
  gameId: string;
  holeNumber: number;
  whats: string[];
}

export const NO_UNSAVED_CHOICES: readonly UnsavedChoice[] = [];

let entries = NO_UNSAVED_CHOICES;
let lastSave = 0;
/** The newest save still on its way for each choice. Only that one may report. */
const running = new Map<string, { save: number; holeNumber: number; key: string }>();
const listeners = new Set<() => void>();

const idOf = (gameId: string, holeNumber: number, key: string) => `${gameId}|${holeNumber}|${key}`;

function replace(next: readonly UnsavedChoice[]): void {
  if (next.length === 0 && entries.length === 0) return;
  entries = next;
  for (const listener of listeners) listener();
}

function without(ids: ReadonlySet<string>): readonly UnsavedChoice[] {
  return entries.filter((e) => !ids.has(idOf(e.gameId, e.holeNumber, e.key)));
}

export function subscribeUnsavedChoices(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getUnsavedChoices(): readonly UnsavedChoice[] {
  return entries;
}

/**
 * Call when a choice is sent. It takes away the old failure for the same
 * choice, and an earlier save that answers late can no longer report.
 */
export function startChoiceSave(choice: {
  gameId: string;
  holeNumber: number;
  /** Several for GIR: one tap can cover both players on a side. */
  keys: readonly string[];
  what: string;
  hit?: boolean;
}): ChoiceSave {
  const { gameId, holeNumber, keys, what, hit } = choice;
  const save = ++lastSave;
  const ids = new Map(keys.map((key) => [key, idOf(gameId, holeNumber, key)]));
  for (const [key, id] of ids) running.set(id, { save, holeNumber, key });
  replace(without(new Set(ids.values())));

  /** The choices this save still speaks for. Empty when it has already answered. */
  const settle = (): string[] =>
    [...ids].flatMap(([key, id]) => {
      if (running.get(id)?.save !== save) return [];
      running.delete(id);
      return [key];
    });

  return {
    saved: () => {
      settle();
    },
    failed: (error) => {
      const failedKeys = settle();
      if (failedKeys.length === 0) return;
      replace([...entries, ...failedKeys.map((key) => ({ gameId, holeNumber, key, what, error, hit }))]);
    },
  };
}

/** The holes with a choice still on its way to the server. We do not know yet that it lacks. */
export function holesBeingSaved(gameId: string, matches: (key: string) => boolean): ReadonlySet<number> {
  const holes = new Set<number>();
  for (const [id, { holeNumber, key }] of running) {
    if (id === idOf(gameId, holeNumber, key) && matches(key)) holes.add(holeNumber);
  }
  return holes;
}

/** The player settled for what stands on the hole, or closed the notice. */
export function dismissUnsavedChoices(gameId: string, holeNumber: number, key?: string): void {
  replace(
    entries.filter(
      (e) => e.gameId !== gameId || e.holeNumber !== holeNumber || (key !== undefined && e.key !== key),
    ),
  );
}

/** Another player may log in on this phone. */
export function clearUnsavedChoices(): void {
  running.clear();
  replace(NO_UNSAVED_CHOICES);
}

/** The error for one choice on a hole, or `null`. */
export function unsavedError(
  list: readonly UnsavedChoice[],
  gameId: string,
  holeNumber: number,
  matches: (key: string) => boolean,
): string | null {
  return list.filter((e) => e.gameId === gameId && e.holeNumber === holeNumber && matches(e.key)).pop()?.error ?? null;
}

/**
 * What the last failed tap on this ball said. The next tap says the same again,
 * also when a flight-mate has changed the ball in the meantime: a plain toggle
 * would then save the opposite. `undefined` when no tap on the ball has failed.
 * «Ingen traff greenen» leaves `hit` out: after it, a tap on a name means «hit».
 */
export function failedHit(
  list: readonly UnsavedChoice[],
  gameId: string,
  holeNumber: number,
  keys: readonly string[],
): boolean | undefined {
  return list.find((e) => e.gameId === gameId && e.holeNumber === holeNumber && keys.includes(e.key))?.hit;
}

/**
 * The holes a page shows a notice for, in hole order. The hole on screen is
 * left out: there the card itself shows the error.
 */
export function unsavedHoles(
  list: readonly UnsavedChoice[],
  gameIds: readonly string[],
  onScreen: { gameId: string; holeNumber: number } | null,
): UnsavedHole[] {
  const holes: UnsavedHole[] = [];
  for (const { gameId, holeNumber, what } of list) {
    if (!gameIds.includes(gameId)) continue;
    if (onScreen && onScreen.gameId === gameId && onScreen.holeNumber === holeNumber) continue;
    const hole = holes.find((h) => h.gameId === gameId && h.holeNumber === holeNumber);
    if (!hole) holes.push({ gameId, holeNumber, whats: [what] });
    else if (!hole.whats.includes(what)) hole.whats.push(what);
  }
  return holes.sort((a, b) => a.holeNumber - b.holeNumber);
}
