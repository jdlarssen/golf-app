import { describe, it, expect } from 'vitest';
import { clampGenderToTee } from './clampGenderToTee';

// Cases moved verbatim from `useGameFormState.test.ts` (AC3) when the helper was
// lifted out of the web wizard hook, plus the all-false boundary the hook never
// hit: a tee with no rating at all must still yield a value, not an empty one.
describe('clampGenderToTee', () => {
  it.each([
    // g, avail, expected
    ['J', { M: true, D: false, J: false }, 'M'], // junior på herre-only → M
    ['D', { M: true, D: false, J: true }, 'M'], // dame utilgjengelig, første tilgjengelige er M
    ['M', { M: true, D: true, J: true }, 'M'], // M tilgjengelig → uendret
    ['J', { M: true, D: true, J: true }, 'J'], // J tilgjengelig → uendret
    ['D', { M: false, D: true, J: true }, 'D'], // D tilgjengelig → uendret
    ['J', { M: false, D: true, J: false }, 'D'], // J utilgjengelig, M utilgjengelig → D
    ['D', { M: false, D: false, J: false }, 'D'], // ingen rating → verdien selv, aldri tom
  ] as const)('%s på avail=%o → %s', (g, avail, expected) => {
    expect(clampGenderToTee(g, avail, null)).toBe(expected);
  });

  // #3097 C: a junior on a tee without a junior rating plays from the
  // category for their gender when the tee has it. Without a known gender, or
  // when the tee lacks that category too, the first available, as before.
  it.each([
    // g, avail, gender, expected
    ['J', { M: true, D: true, J: false }, 'ladies', 'D'], // juniorjente på herre+dame-tee → D
    ['J', { M: true, D: true, J: false }, 'mens', 'M'], // juniorgutt → M
    ['J', { M: false, D: true, J: false }, 'mens', 'D'], // gutt, ingen herrerating → første som finnes
    ['J', { M: true, D: false, J: false }, 'ladies', 'M'], // jente, ingen damerating → første som finnes
    ['J', { M: true, D: true, J: false }, null, 'M'], // ukjent kjønn → første som finnes, som før
    ['J', { M: true, D: true, J: true }, 'ladies', 'J'], // teen har junior → J
    ['D', { M: true, D: false, J: true }, 'ladies', 'M'], // ikke junior: uendret regel
    ['M', { M: false, D: true, J: true }, 'mens', 'D'], // ikke junior: uendret regel
  ] as const)('%s på avail=%o, kjønn %s → %s', (g, avail, gender, expected) => {
    expect(clampGenderToTee(g, avail, gender)).toBe(expected);
  });
});
