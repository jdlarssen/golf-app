/**
 * Which map place a course name means (#2464) — pure TS, no I/O (Type A).
 *
 * Both names are split into words, in small letters. Words of 2 letters or
 * fewer do not count, and neither do the words every golf course has
 * («golf», «golfklubb», «links» …) or that only describe the course («par»,
 * «hull», «nord»). The candidate that shares the most words, as a share of
 * the course name's words, wins. A tie at the top is no hit, and so is no
 * shared word: a wrong place is worse than none, because a wrong place gives
 * the wrong weather without anyone seeing it.
 *
 * Measured on staging 20.12 (contract on #2464): the loose match (first golf
 * course in the answer) put «Oslo Golfklubb» at Grønmo; this one puts it at
 * Bogstad and made 0 wrong hits in 49 course names.
 */

/** Words that do not tell one golf course from another. */
const IGNORED_WORDS = new Set([
  'golf',
  'golfklubb',
  'golfbane',
  'golfpark',
  'golfsenter',
  'club',
  'course',
  'links',
  'klubb',
  'bane',
  'the',
  'par',
  'hull',
  'holes',
  'nord',
  'sør',
  'øst',
  'vest',
  'north',
]);

/** The words of a name that count. Words of 2 letters or fewer never do («gk», «og», «of»). */
export function nameWords(name: string): string[] {
  return name
    .normalize('NFC')
    .toLocaleLowerCase('nb')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 2 && !IGNORED_WORDS.has(word));
}

/** The one candidate the name means, or null when none or several fit as well. */
export function courseNameMatch<T extends { name: string }>(name: string, candidates: readonly T[]): T | null {
  const words = new Set(nameWords(name));
  if (words.size === 0) return null;

  let best: T | null = null;
  let bestShare = 0;
  let tied = false;
  for (const candidate of candidates) {
    const shared = new Set(nameWords(candidate.name).filter((word) => words.has(word))).size;
    const share = shared / words.size;
    if (share === 0) continue;
    if (share > bestShare) {
      best = candidate;
      bestShare = share;
      tied = false;
    } else if (share === bestShare) {
      tied = true;
    }
  }
  return tied ? null : best;
}
