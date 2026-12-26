import { describe, expect, it } from 'vitest';
import { rulesPageHref } from './formatVisibility';

describe('rulesPageHref', () => {
  it('links to the rules page of a format that has one', () => {
    expect(rulesPageHref('stableford')).toBe('/spillformater/stableford');
  });

  it.each(['mini_cup', 'mixed_round'] as const)('has no link for %s, whose page is not public yet (#3199, #3209)', (mode) => {
    expect(rulesPageHref(mode)).toBeUndefined();
  });
});
