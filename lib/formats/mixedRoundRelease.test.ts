import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODE_LABELS } from '@/lib/scoring/modes/types';
import en from '@/messages/en.json';
import no from '@/messages/no.json';

// The round with new teams along the way (#3209) is not released, and its name
// can still change. Both are held here until the owner switches the format on.
const NAME = MODE_LABELS.mixed_round;

/** Every text in a catalog that holds `word`, by its path. */
function textsWith(word: string, node: unknown, path = ''): [string, string][] {
  if (typeof node === 'string') return node.toLowerCase().includes(word.toLowerCase()) ? [[path, node]] : [];
  if (node === null || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([key, value]) => textsWith(word, value, path ? `${path}.${key}` : key));
}

describe('mixed_round before the release', () => {
  // A new name goes into MODE_LABELS, and this test lists the labels to follow.
  // Sentences say «Spillet», so none of them has to change.
  it.each([
    ['no', no, 'Velg'],
    ['en', en, 'Choose'],
  ])('%s: only the labels have the name', (_locale, catalog, choose) => {
    const texts = Object.fromEntries(textsWith(NAME, catalog));
    expect(Object.values(texts).sort()).toEqual([NAME, NAME, `${choose} ${NAME.toLowerCase()}`].sort());
    expect(catalog.modes.mixed_round).toBe(NAME);
  });

  it('the catalogue gets the format switched off', () => {
    const dir = join(process.cwd(), 'supabase/migrations');
    const rows = readdirSync(dir)
      .map((file) => readFileSync(join(dir, file), 'utf8'))
      .flatMap((sql) => sql.match(/\('mixed_round', 'mixed_round',[^)]*\)/g) ?? []);
    expect(rows).toEqual(["('mixed_round', 'mixed_round', '@/lib/scoring/modes/mixedRound', false, false)"]);
  });
});
