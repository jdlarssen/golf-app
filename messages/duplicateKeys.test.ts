import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { routing } from '@/i18n/routing';

/**
 * `JSON.parse` keeps the last of two equal keys and says nothing, so a text that
 * a merge left in twice changes without a trace. This reads the file as text and
 * gives the full path of every key that stands twice in the same object.
 */
function duplicateKeys(json: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node, path: string[]) => {
    if (ts.isArrayLiteralExpression(node)) node.elements.forEach((element, index) => visit(element, [...path, String(index)]));
    if (!ts.isObjectLiteralExpression(node)) return;
    const seen = new Set<string>();
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property) || !ts.isStringLiteral(property.name)) throw new Error(`Not JSON at ${path.join('.')}`);
      const here = [...path, property.name.text];
      if (seen.has(property.name.text)) found.push(here.join('.'));
      seen.add(property.name.text);
      visit(property.initializer, here);
    }
  };
  visit(ts.parseJsonText('messages.json', json).statements[0].expression, []);
  return found;
}

describe('duplicateKeys', () => {
  it('finds a key that stands twice, at the top and inside other objects', () => {
    expect(duplicateKeys('{ "a": "1", "b": "2", "a": "3" }')).toEqual(['a']);
    expect(duplicateKeys('{ "link": { "note": { "ok": "1", "ok": "1" } }, "list": [{ "x": 1, "x": 2 }] }')).toEqual([
      'link.note.ok',
      'list.0.x',
    ]);
    expect(duplicateKeys('{ "link": { "a": "1" }, "link": { "b": "2" } }')).toEqual(['link']);
  });

  it('is not led astray by quotes, braces and escapes in the texts', () => {
    const text = String.raw`"{count, plural, one {\"a\": {} other \\"`;
    expect(duplicateKeys(`{ "a": ${text}, "b": { "c": ${text}, "c": ${text} } }`)).toEqual(['b.c']);
    expect(duplicateKeys(String.raw`{ "a": "1", "\u0061": "2" }`)).toEqual(['a']);
  });

  it('lets the same key stand in two different objects', () => {
    expect(duplicateKeys('{ "a": { "title": "1" }, "b": { "title": "2" }, "title": "3" }')).toEqual([]);
  });
});

it.each(routing.locales)('messages/%s.json has no key twice in the same object', (locale) => {
  expect(duplicateKeys(readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8'))).toEqual([]);
});
