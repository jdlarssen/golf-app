import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import no from '@/messages/no.json';

/**
 * Two sides against each other in a cup is «en match», on the web and in the app. The
 * owner's answer of 31 December 2026. «Lagkamp» is the whole cup between two teams, and in
 * a knockout «plasskamp» and «kampen om 5. plass» are the agreed names (#3199). The three
 * parts of a Nassau are «oppgjør», the owner's answer of 1 January 2027.
 */
const AGREED = /lagkamp\w*|plasskamp\w*|kamp(en)? om( |$|['`)}])/gi;
const saysKamp = (text: string) => /kamp(?!anje)/i.test(text.replace(AGREED, ''));

/** Texts that are not about a cup. A new one belongs here only if no cup shows it. */
const OUTSIDE_THE_CUP = {
  messages: [
    // Rules and advice for a single round. «Jevn kamp» and «kampen om bango» are not matches.
    'formatGuide.content.singles_matchplay.',
    'formatGuide.content.bingo_bango_bongo.',
    'arrangeGuide.',
  ],
  files: [
    // What the round report is asked for. Nobody reads it on a screen.
    'lib/games/roundReportPrompt.ts',
  ],
};

function texts(node: unknown, path = ''): [string, string][] {
  if (typeof node === 'string') return [[path, node]];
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

const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

it('the web’s texts say match, not kamp', () => {
  const found = texts(no).filter(
    ([path, text]) => saysKamp(text) && !OUTSIDE_THE_CUP.messages.some((prefix) => path.startsWith(prefix)),
  );
  expect(found).toEqual([]);
});

it('the three parts of a Nassau are not matches either', () => {
  expect(texts(no).filter(([path, text]) => /nassau/i.test(path) && /match(?!play)/i.test(text))).toEqual([]);
});

it('the app’s texts, and those written in the code, say match, not kamp', () => {
  const found = ['app', 'components', 'lib', 'native/app/src'].flatMap(sourceFiles).flatMap((path) =>
    OUTSIDE_THE_CUP.files.includes(path)
      ? []
      : withoutComments(readFileSync(path, 'utf8'))
          .split('\n')
          .filter(saysKamp)
          .map((line) => `${path}: ${line.trim()}`),
  );
  expect(found).toEqual([]);
});

it.each([
  ['Kampene er klare', true],
  ['{count, plural, one {# kamp} other {# kamper}}', true],
  ['Sett opp en lagkamp', false],
  ['Plasskampene i runde 1', false],
  ['Kampen om {place}. plass', false],
  ['Kampanjen varer til fredag', false],
])('«%s» is a cup match by the wrong name: %s', (text, wrong) => {
  expect(saysKamp(text)).toBe(wrong);
});
