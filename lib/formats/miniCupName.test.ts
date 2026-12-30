import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import { MODE_LABELS } from '@/lib/scoring/modes/types';

/** The code says `mini_cup` and miniCup. Players read «Sluttspill», in English «Knockout». */
const OLD_NAME = /\bminicup/;

function texts(node: unknown, path = ''): string[] {
  if (typeof node === 'string') return [`${path}: ${node}`];
  if (node === null || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([key, value]) => texts(value, path ? `${path}.${key}` : key));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('the name of mini_cup (#3199)', () => {
  it('is Sluttspill, and Knockout in English', () => {
    expect(MODE_LABELS.mini_cup).toBe('Sluttspill');
    expect([no.modes.mini_cup, no.wizard.ready.modeSummary.mini_cup]).toEqual(['Sluttspill', 'Sluttspill']);
    expect([en.modes.mini_cup, en.wizard.ready.modeSummary.mini_cup]).toEqual(['Knockout', 'Knockout']);
  });

  it('the names are used for nothing else, such as a cup with elimination rounds', () => {
    const elsewhere = [...texts(no), ...texts(en)].filter(
      // The page for a whole knockout and the keys of a ball in one are the format's own texts.
      (line) =>
        /: [\s\S]*\b(sluttspill|knockout)/i.test(line) &&
        !/^\S*(mini_?cup|knockoutPage\.|\.knockoutBall:|\.knockout_setup_locked:|\.knockout_player_twice:)/i.test(line),
    );
    expect(elsewhere).toEqual([]);
  });

  it('the working name is in no text, on the web or in the app', () => {
    const inMessages = [...texts(no), ...texts(en)].filter((line) => /: [\s\S]*\bminicup/i.test(line));
    // Outside comments the code only writes mini_cup and miniCup, so a small c is a text.
    const inCode = ['app', 'components', 'lib', 'native/app/src'].flatMap(sourceFiles).filter((path) =>
      OLD_NAME.test(
        readFileSync(path, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/(^|\s)\/\/.*$/gm, '')
          .replace(/Minicup/g, 'minicup'),
      ),
    );
    expect({ inMessages, inCode }).toEqual({ inMessages: [], inCode: [] });
  });
});
