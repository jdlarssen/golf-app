import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import config from '../vitest.config';

/**
 * A logic test (`.test.ts`) runs in Node, without a browser. Code that asks
 * `typeof window === 'undefined'` then returns early, and its test can be green
 * without having tested anything. The number of tests does not show it.
 *
 * So this guard walks the imports from every logic test, through all links,
 * and asks that each one reaching browser code is on `JSDOM_LOGIC_TESTS` in
 * `vitest.config.ts`.
 *
 * What it can not see: a package in node_modules, and `import()` of a path that
 * is put together at run time.
 */

const ROOT = join(__dirname, '..');

/** The logic tests the `dom` project runs, as paths (the config escapes `[` and `(`). */
function jsdomLogicTests(): string[] {
  for (const project of config.test?.projects ?? []) {
    if (typeof project !== 'object' || !('test' in project) || project.test?.name !== 'dom') continue;
    return (project.test.include ?? []).filter((glob) => !glob.includes('*')).map((glob) => glob.replaceAll('\\', ''));
  }
  throw new Error('vitest.config.ts has no project called "dom"');
}

const BROWSER_NAMES = new Set([
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'matchMedia',
]);
/** Files where the name is the file's own variable, not the browser's. */
const OWN_VARIABLE: Record<string, readonly string[]> = {
  'app/api/cron/evening-before/route.ts': ['window'],
};
const SOURCE = /\.(ts|tsx|mts|js|jsx|mjs)$/;
const LOGIC_TEST = /\.(test|spec)\.(ts|mts|cts|js|mjs|cjs)$/;
const ENDINGS = ['', '.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js'];

type Module = { imports: string[]; browser: string[] };

/** True for an import or export that is gone after compilation. */
function isTypeOnly(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly;
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  const named = clause.namedBindings;
  return (
    !clause.name &&
    !!named &&
    ts.isNamedImports(named) &&
    named.elements.length > 0 &&
    named.elements.every((element) => element.isTypeOnly)
  );
}

/** `globalThis`, also behind a cast: `(globalThis as { window?: unknown })`. */
function isGlobalObject(node: ts.Expression): boolean {
  let inner = node;
  while (ts.isParenthesizedExpression(inner) || ts.isAsExpression(inner) || ts.isNonNullExpression(inner)) {
    inner = inner.expression;
  }
  return ts.isIdentifier(inner) && /^(globalThis|global|window|self)$/.test(inner.text);
}

/** `globalThis['window']` and `'window' in globalThis`. */
function isNamedByString(node: ts.StringLiteralLike): boolean {
  const { parent } = node;
  if (ts.isElementAccessExpression(parent)) return isGlobalObject(parent.expression);
  return (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.InKeyword &&
    isGlobalObject(parent.right)
  );
}

/** `x.document`, `{ document: … }` and `<document>` name something else. */
function isOtherName(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return !isGlobalObject(parent.expression);
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  if (ts.isJsxAttribute(parent)) return true;
  return (
    (ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent)) &&
    parent.name === node
  );
}

function readModule(file: string, source: string): { specifiers: string[]; browser: string[] } {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const specifiers: string[] = [];
  const browser = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const from = node.moduleSpecifier;
      if (from && ts.isStringLiteral(from) && !isTypeOnly(node)) specifiers.push(from.text);
      if (from) return;
    }
    if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      const callee = node.expression.getText(tree);
      if (first && ts.isStringLiteralLike(first) && /^(import|require|vi\.importActual|vi\.importMock)$/.test(callee)) {
        specifiers.push(first.text);
      }
    }
    if (ts.isIdentifier(node) && BROWSER_NAMES.has(node.text) && !isOtherName(node)) browser.add(node.text);
    if (ts.isStringLiteralLike(node) && BROWSER_NAMES.has(node.text) && isNamedByString(node)) browser.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { specifiers, browser: [...browser] };
}

function buildGraph(files: readonly string[]) {
  const known = new Set(files);
  const modules = new Map<string, Module>();
  const load = (file: string): Module => {
    const cached = modules.get(file);
    if (cached) return cached;
    const { specifiers, browser } = readModule(file, readFileSync(join(ROOT, file), 'utf8'));
    const imports = specifiers.flatMap((specifier) => {
      if (!specifier.startsWith('@/') && !specifier.startsWith('.')) return []; // a package
      const base = specifier.startsWith('@/') ? specifier.slice(2) : join(dirname(file), specifier);
      const found = ENDINGS.map((ending) => normalize(base + ending)).find((path) => known.has(path));
      return found ? [found] : []; // json, css, …
    });
    const own = OWN_VARIABLE[file] ?? [];
    const loaded = { imports, browser: browser.filter((name) => !own.includes(name)) };
    modules.set(file, loaded);
    return loaded;
  };

  /** The chain of files from the test to the nearest browser code, or null. */
  return function chainToBrowserCode(test: string): string | null {
    const cameFrom = new Map<string, string | null>([[test, null]]);
    const queue = [test];
    for (const file of queue) {
      const { imports, browser } = load(file);
      if (browser.length > 0) {
        const chain: string[] = [];
        for (let at: string | null = file; at !== null; at = cameFrom.get(at) ?? null) chain.unshift(at);
        return `${chain.join(' → ')} (${browser.join(', ')})`;
      }
      for (const next of imports) {
        if (cameFrom.has(next)) continue;
        cameFrom.set(next, file);
        queue.push(next);
      }
    }
    return null;
  };
}

describe('the environment of the logic tests', () => {
  // Tracked files and new ones, never the ignored ones (.next, node_modules).
  const files = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    // Git still names a file that is deleted but not committed.
    .filter((file) => SOURCE.test(file) && !/^(native|e2e)\//.test(file) && existsSync(join(ROOT, file)));
  const logicTests = files.filter((file) => LOGIC_TEST.test(file));
  const listed = jsdomLogicTests();

  it('a test that reaches browser code is on the list in vitest.config.ts', () => {
    expect(logicTests.length).toBeGreaterThan(900);
    const chainToBrowserCode = buildGraph(files);
    const missing = logicTests.filter((test) => !listed.includes(test)).flatMap((test) => chainToBrowserCode(test) ?? []);
    expect(
      missing,
      'These tests reach code that behaves differently without a browser. Add the test file to JSDOM_LOGIC_TESTS in vitest.config.ts.',
    ).toEqual([]);
    // Reads about 2300 files: 2 s alone, 8 s seen on a busy machine.
  }, 60_000);

  it('no file on the list asks for Node itself', () => {
    const inNode = listed.filter((file) => /@(vitest|jest)-environment/.test(readFileSync(join(ROOT, file), 'utf8')));
    expect(inNode).toEqual([]);
  });

  it('every file on the list exists', () => {
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((file) => !logicTests.includes(file))).toEqual([]);
  });

  it.each([
    ['typeof window', "if (typeof window === 'undefined') return;", ['window']],
    ['a property of globalThis', 'globalThis.localStorage.clear();', ['localStorage']],
    ['a property behind a cast', 'if (!(globalThis as { document?: unknown }).document) return;', ['document']],
    ['a name in a string', "if (!('window' in globalThis)) return; globalThis['navigator'];", ['window', 'navigator']],
    ['a comment and a string', "// window\nconst a = 'document';", []],
    ['a property with the same name', 'const a = { window: 1 }; a.window;', []],
    ['a type', 'type A = typeof window; let b: Window;', []],
  ])('reads %s', (_name, source, expected) => {
    expect(readModule('a.ts', source).browser).toEqual(expected);
  });

  it('follows every way to load a module, but not types', () => {
    const source = `
      import a from './a';
      import type { B } from './b';
      import { type C } from './c';
      export * from './d';
      import {
        e,
      } from './e';
      const f = () => import('./f');
      await vi.importActual('./g');
    `;
    expect(readModule('x.ts', source).specifiers).toEqual(['./a', './d', './e', './f', './g']);
  });
});
