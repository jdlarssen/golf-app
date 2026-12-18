// native/app/src/metroReach.test.ts
// #3097 PR 2: Metro serverer bare filer i appen og i repoets `lib/`
// (`watchFolders` i `metro.config.js`). En kjøretids-import fra `app/[locale]`
// eller en annen mappe utenfor kompilerer og består jest, men appen viser rød
// skjerm («Unable to resolve») først i et ekte bygg. Denne testen finner det
// før bygget. `import type` fjernes ved kompilering og kan peke hvor som helst.
import fs from 'node:fs';
import path from 'node:path';

const APP = path.join(__dirname, '..');
const SRC = path.join(APP, 'src');
const SHARED_LIB = path.join(APP, '..', '..', 'lib');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [full] : [];
  });
}

/** Kjøretids-importene i en fil: `import`/`export … from`, uten `import type`. */
function runtimeSpecifiers(source: string): string[] {
  return [...source.matchAll(/^(?:import|export)\b([^;]*?)\bfrom\s+['"]([^'"]+)['"]/gms)]
    .filter(([, clause]) => !/^\s+type\b/.test(clause!))
    .map(([, , spec]) => spec!);
}

const inside = (file: string, dir: string) => !path.relative(dir, file).startsWith('..');

it('hver kjøretids-import fra appen når en fil Metro kan servere', () => {
  const outside = walk(SRC).flatMap((file) =>
    runtimeSpecifiers(fs.readFileSync(file, 'utf8'))
      .filter((spec) => spec.startsWith('.'))
      .map((spec) => ({ file: path.relative(APP, file), target: path.resolve(path.dirname(file), spec) }))
      .filter(({ target }) => !inside(target, APP) && !inside(target, SHARED_LIB))
      .map(({ file, target }) => `${file} → ${path.relative(path.join(APP, '..', '..'), target)}`),
  );
  expect(outside).toEqual([]);
});

it('fanger en kjøretids-import fra app/[locale], men ikke en type-import', () => {
  expect(runtimeSpecifiers("import { a } from '../../app/[locale]/x';")).toEqual(['../../app/[locale]/x']);
  expect(runtimeSpecifiers("import type { A } from '../../app/[locale]/x';")).toEqual([]);
  expect(runtimeSpecifiers("import {\n  a,\n  b,\n} from '../y';")).toEqual(['../y']);
});
