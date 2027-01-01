// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { roundGameId } from '@/lib/cup/roundGameId';
import { isUuid } from '@/lib/url/isUuid';
import { stableId } from './stableId';

describe('stableId', () => {
  it('the same parts give the same uuid, other parts another', () => {
    const id = stableId(['invite', 'round', 'ola']);
    expect(isUuid(id)).toBe(true);
    expect(stableId(['invite', 'round', 'ola'])).toBe(id);
    expect(stableId(['invite', 'round', 'per'])).not.toBe(id);
  });

  it('the ids of a cup round are the ones they have always been', () => {
    expect(roundGameId('cup', ['b', 'a'], 'plan')).toBe('5759fb48-3619-82c1-92d8-3c217190c78b');
  });
});
