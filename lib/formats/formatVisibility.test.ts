import { describe, expect, it } from 'vitest';
import { canRepeatOnWeb, rulesPageHref } from './formatVisibility';

describe('rulesPageHref', () => {
  it('links to the rules page of a format that has one', () => {
    expect(rulesPageHref('stableford')).toBe('/spillformater/stableford');
  });

  it.each(['mini_cup', 'mixed_round'] as const)('has no link for %s, whose page is not public yet (#3199, #3209)', (mode) => {
    expect(rulesPageHref(mode)).toBeUndefined();
  });
});

describe('canRepeatOnWeb', () => {
  it('is no for Byttelag only: the web cannot set it up (#3209)', () => {
    expect(canRepeatOnWeb('mixed_round')).toBe(false);
    expect(['mini_cup', 'stableford', 'best_ball'].every(canRepeatOnWeb)).toBe(true);
  });
});
