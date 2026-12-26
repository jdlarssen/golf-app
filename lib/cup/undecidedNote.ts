/** One match without a result, as the web's list and the app's answer carry it (#3174). */
export type UndecidedMatch = { label: string | null; holes: number[]; finished: boolean };

/** The keys under `cup.undecided`, and the values each one takes. */
export type UndecidedText = 'item' | 'itemMany' | 'more' | 'finish' | 'fix' | 'fixFinished';

const MAX_NAMED = 5;
const MAX_HOLES = 3;

/**
 * What whoever finishes a round or a cup reads about the matches without a
 * result, or `null` when there are none. Web and app give their own `say`, so
 * they name the same matches in the same words. It never tells the score.
 *
 * Imports nothing: the native app reads this file by relative path.
 */
export function undecidedNote(
  matches: readonly UndecidedMatch[] | undefined,
  matchFallback: string,
  say: (key: UndecidedText, values: Record<string, string | number>) => string,
): string | null {
  if (!matches || matches.length === 0) return null;
  const count = matches.length;
  const named = matches.slice(0, MAX_NAMED).map(({ label, holes }) => {
    const match = label ?? matchFallback;
    if (holes.length === 0) return match;
    return holes.length > MAX_HOLES
      ? say('itemMany', { match, count: holes.length })
      : say('item', { match, count: holes.length, holes: holes.join(', ') });
  });
  const list = named.join(', ') + (count > MAX_NAMED ? ` ${say('more', { count: count - MAX_NAMED })}` : '');
  return [
    say('finish', { count, matches: list }),
    ...(matches.some((match) => match.holes.length > 0) ? [say('fix', { count })] : []),
    ...(matches.some((match) => match.finished && match.holes.length > 0) ? [say('fixFinished', {})] : []),
  ].join(' ');
}
