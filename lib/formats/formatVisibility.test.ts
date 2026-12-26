import { describe, expect, it } from 'vitest';
import { rulesPageHref } from './formatVisibility';

describe('rulesPageHref', () => {
  it('links to the rules page of a format that has one', () => {
    expect(rulesPageHref('stableford')).toBe('/spillformater/stableford');
  });

  it('has no link for the minicup, whose page is not public yet (#3199)', () => {
    expect(rulesPageHref('mini_cup')).toBeUndefined();
  });
});
