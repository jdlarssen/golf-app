// native/app/scripts/packages-check.test.js
// #3041: butikkbygget stopper når pakkene i node_modules ikke er de låste.
import { spawnSync } from 'child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const SCRIPT = join(__dirname, 'packages-check.js');

const dirs = [];
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const LOCKED = {
  '': { name: 'app' },
  'node_modules/expo': { version: '57.0.4' },
  'node_modules/expo/node_modules/ws': { version: '8.0.0' },
  'node_modules/fsevents': { version: '2.3.3', optional: true },
};
const { '': _root, 'node_modules/fsevents': _optional, ...INSTALLED } = LOCKED;

function check(installed) {
  const dir = mkdtempSync(join(tmpdir(), 'packages-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ packages: LOCKED }));
  if (installed) {
    mkdirSync(join(dir, 'node_modules'));
    writeFileSync(join(dir, 'node_modules', '.package-lock.json'), JSON.stringify({ packages: installed }));
  }
  const { status, stdout, stderr } = spawnSync('node', [SCRIPT, dir], { encoding: 'utf8' });
  return { status, out: stdout + stderr };
}

it('de låste pakkene går gjennom, også uten en valgfri pakke for et annet system', () => {
  expect(check(INSTALLED).status).toBe(0);
});

it.each([
  ['en eldre versjon', { ...INSTALLED, 'node_modules/expo': { version: '57.0.1' } }, 'expo 57.0.1 (låst: 57.0.4)'],
  ['en pakke som mangler', { 'node_modules/expo': { version: '57.0.4' } }, 'ws mangler (låst: 8.0.0)'],
  ['ingen pakker', null, 'Ingen pakker er installert'],
])('%s stopper bygget og sier hva som må kjøres', (_name, installed, detail) => {
  const { status, out } = check(installed);
  expect(status).toBe(1);
  expect(out).toContain(detail);
  expect(out).toContain('&& npm ci');
});

it('en låsefil som ikke kan leses, stopper også', () => {
  const dir = mkdtempSync(join(tmpdir(), 'packages-'));
  dirs.push(dir);
  expect(spawnSync('node', [SCRIPT, dir]).status).not.toBe(0);
});
