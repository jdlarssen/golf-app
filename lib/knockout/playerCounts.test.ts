import { describe, expect, it } from 'vitest';
import { splitFormatsForCount } from '@/lib/wizard/formatRecommendation';
import { knockoutFitsCount, playerCountChoices } from './playerCounts';

describe('how many a whole knockout can have', () => {
  it.each([
    ['nothing more is allowed, or it could not be read', [], [4]],
    ['eight is allowed', [8], [4, 8]],
    ['both, in whatever order the server says it', [16, 8], [4, 8, 16]],
    ['a size this build does not know', [8, 32], [4, 8]],
  ])('%s', (_name, allowed, choices) => {
    expect(playerCountChoices(allowed)).toEqual(choices);
  });
});

describe('the formats the app offers for a number of players', () => {
  const formats = [{ slug: 'mini_cup' }, { slug: 'stableford' }];
  const offered = (count: number, allowed: number[]) => {
    const { recommended, others } = splitFormatsForCount(
      formats, count, undefined, undefined, knockoutFitsCount(playerCountChoices(allowed)),
    );
    return [recommended, ...others].some((format) => format?.slug === 'mini_cup');
  };
  const counts = Array.from({ length: 16 }, (_, i) => i + 1);

  it('only four when the server allows no more', () => {
    expect(counts.filter((count) => offered(count, []))).toEqual([4]);
  });

  it('four, eight and sixteen when both are on, and nothing between', () => {
    expect(counts.filter((count) => offered(count, [8, 16]))).toEqual([4, 8, 16]);
  });

  it('without the rule of the app the list is the one the web has', () => {
    expect(counts.filter((count) => splitFormatsForCount(formats, count, undefined).recommended?.slug === 'mini_cup')).toEqual([4]);
  });
});
