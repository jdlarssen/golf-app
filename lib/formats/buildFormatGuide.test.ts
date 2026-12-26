import { describe, expect, it } from 'vitest';
import { getFormatGuideEntries } from './buildFormatGuide';
import { PUBLIC_FORMAT_SLUGS } from './formatVisibility';

describe('getFormatGuideEntries', () => {
  it('has a row for every format with a rules page, and none for the minicup (#3199) or Byttelag (#3209)', async () => {
    const modes = new Set((await getFormatGuideEntries()).map((entry) => entry.mode));
    expect([...modes].sort()).toEqual([...PUBLIC_FORMAT_SLUGS].sort());
    expect(modes.has('mini_cup')).toBe(false);
    expect(modes.has('mixed_round')).toBe(false);
  });
});
