import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

type Proof = { name: string; about: string; minutes: number; noWorker?: true };
/**
 * The browser proofs, one test per script in this folder. They run in the e2e
 * job (@gate) against `next start` and the local database of the run. A proof is
 * a plain node script so that it also runs against a preview and the shared test
 * database. Green here never sets `staging-verified` (docs/staging-testing.md).
 */
const PROOFS: readonly Proof[] = [
  { name: 'gv5', about: 'et avslag lar det du har skrevet stå, og listene viser dem som er med nå', minutes: 12 },
  // gv2 ran green on d15888a89 (run 52111137677): 25 points in both engines.
  { name: 'gv3', about: 'utkast, Hjem, liga og green: sju forløp', minutes: 10 },
];

type Engine = 'chromium' | 'webkit';

async function node(script: string, engine: Engine, minutes: number, noWorker?: boolean): Promise<{ code: number | null; log: string }> {
  const out = `test-results/proof/${engine}/${script}`;
  mkdirSync(out, { recursive: true });
  const child = spawn('node', [`e2e/proof/${script}.mjs`], {
    env: { ...process.env, BASE: test.info().project.use.baseURL, OUT: out, BROWSER: engine, ...(noWorker && { NO_WORKER: '1' }) },
    signal: AbortSignal.timeout(minutes * 60_000),
  });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (text: string) => {
      log += text;
      process.stdout.write(text);
    });
  }
  const code = await new Promise<number | null>((done) => {
    child.on('close', done);
    child.on('error', (err) => {
      log += `\n${err.message}`;
    });
  });
  return { code, log };
}

test.describe('Nettleserprøver @gate', () => {
  test.describe.configure({ retries: 0 });

  test.beforeAll(async () => {
    const { code, log } = await node('seed', 'chromium', 1);
    expect(code, log).toBe(0);
  });

  // Safari's engine last: most of the players have an iPhone, and the red points of the first round are known by then.
  const inBoth = (proofs: readonly Proof[]) => (['chromium', 'webkit'] as const).flatMap((engine) => proofs.map((proof) => ({ engine, ...proof })));
  for (const { engine, name, about, minutes, noWorker } of inBoth(PROOFS)) {
    test(`${engine} ${name}: ${about}`, async () => {
      test.setTimeout((minutes + 1) * 60_000);
      const { code, log } = await node(name, engine, minutes, noWorker);
      await test.info().attach('logg', { body: log, contentType: 'text/plain' });
      expect(code, log.split('\n').filter((line) => /^(FEIL|STOPPET)|Error/.test(line.trim())).join('\n')).toBe(0);
    });
  }
});
