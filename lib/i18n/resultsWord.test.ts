import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import no from '@/messages/no.json';

/**
 * The board with everybody's result is «Resultater» in Norwegian, never «leaderboard».
 * The owner's answer of 31 December 2026. English texts, keys, addresses and code keep the word.
 */
const saysLeaderboard = (text: string) => /leader[\s-]?board/i.test(text);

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

/** Written to the log only. */
const LOG = ['leaderboard export scores'];

/** Where a string is read by people even when the word stands alone: `title="Leaderboard"`. */
const SHOWN =
  /^(title|subtitle|heading|label|\w+Label|kicker|text|body|description|caption|alt|placeholder|aria-label|accessibilityLabel)$/;

/** The attribute, property or default value a string is given to. */
function givenTo(node: ts.Node): string | null {
  const { parent } = node;
  if (ts.isJsxExpression(parent)) return ts.isJsxAttribute(parent.parent) ? givenTo(parent) : 'text';
  if (ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent) || ts.isBindingElement(parent))
    return parent.name.getText().replace(/['"]/g, '');
  return null;
}

/** Text between tags, the word among others in a string, and the word alone in a field people read. */
function writtenInCode(path: string, code: string): string[] {
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && saysLeaderboard(node.text)) found.push(node.text.trim());
    if (
      (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) &&
      /\s/.test(node.text.trim()) &&
      /(^|[\s«])leader[\s-]?board(et|en|s)?([\s.,:!?»]|$)/i.test(node.text)
    )
      found.push(node.text.trim());
    if (
      ts.isStringLiteralLike(node) &&
      /^leader[\s-]?board(et|en|s)?$/i.test(node.text.trim()) &&
      SHOWN.test(givenTo(node) ?? '')
    )
      found.push(node.text.trim());
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found.filter((text) => !LOG.includes(text));
}

it('the Norwegian texts say resultater, not leaderboard', () => {
  expect(texts(no).filter(([, text]) => saysLeaderboard(text))).toEqual([]);
});

it('no screen, mail or notice has the word written in the code', () => {
  const found = ['app', 'components', 'lib', 'native/app/src'].flatMap(sourceFiles).flatMap((path) => {
    // What the build loops call their own pictures.
    if (path.startsWith('lib/loops/')) return [];
    const code = readFileSync(path, 'utf8');
    return saysLeaderboard(code) ? writtenInCode(path, code).map((text) => `${path}: ${text}`) : [];
  });
  expect(found).toEqual([]);
});

it('a note for the change log says resultater, unless it quotes the old word', () => {
  const found = readdirSync('.changes')
    .filter((name) => name.endsWith('.md') && name !== 'README.md')
    .filter((name) => saysLeaderboard(readFileSync(join('.changes', name), 'utf8').replace(/«[^»]*»/g, '')));
  expect(found).toEqual([]);
});

it.each([
  ['<h1>Leaderboard</h1>', ['Leaderboard']],
  ["const s = 'Se leaderboardet nå';", ['Se leaderboardet nå']],
  ["const route = '/games/1/leaderboard';", []],
  ["navigate('Leaderboard');", []],
  ['<Tile title="Leaderboard" />', ['Leaderboard']],
  ["<p>{'Leaderboard'}</p>", ['Leaderboard']],
  ["const tile = { label: 'Leaderboard' };", ['Leaderboard']],
  ["function Tile({ boardLabel = 'Leaderboard' }) {}", ['Leaderboard']],
  ['<Stack.Screen name="Leaderboard" testID="leaderboard" />', []],
])('%s: the visible texts with the word are %j', (code, visible) => {
  expect(writtenInCode('x.tsx', code)).toEqual(visible);
});
