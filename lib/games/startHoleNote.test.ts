import { describe, expect, it } from 'vitest';
import { MODE_LABELS } from '@/lib/scoring/modes/types';
import { showsStartHoleNote } from './startHoleNote';

// Type A (#3174): when a round asks the group to start on hole 1.
describe('showsStartHoleNote', () => {
  it('is for skins, wolf and byttelag only', () => {
    const shown = Object.keys(MODE_LABELS).filter((mode) => showsStartHoleNote({ mode, startType: 'first_tee' }));
    expect([...shown].sort()).toEqual(['mixed_round', 'skins', 'wolf']);
  });

  it.each(['skins', 'wolf', 'mixed_round'])('%s: not when every group starts on its own hole', (mode) => {
    expect(showsStartHoleNote({ mode, startType: 'shotgun' })).toBe(false);
  });

  it.each([
    ['draft', true],
    ['scheduled', true],
    ['active', false],
    ['finished', false],
  ])('a round that is %s: %s', (status, shown) => {
    expect(showsStartHoleNote({ mode: 'skins', startType: 'first_tee', status })).toBe(shown);
  });

  it('a round stored on the phone before the start type was: first tee', () => {
    expect(showsStartHoleNote({ mode: 'wolf', startType: undefined, status: 'scheduled' })).toBe(true);
  });
});
