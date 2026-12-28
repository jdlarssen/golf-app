import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/**
 * One browser proof for #3044, in Chromium and in Safari's engine, against
 * `next start` and a local database. Never a pull request.
 */
async function node(script: string, engine: string, minutes: number): Promise<{ code: number | null; log: string }> {
  const out = `test-results/proof/${engine}/${script}`;
  mkdirSync(out, { recursive: true });
  const child = spawn('node', [`e2e/proof/${script}.mjs`], {
    // WebKit cannot hold a request back while the page has a service worker.
    env: { ...process.env, BASE: test.info().project.use.baseURL, OUT: out, BROWSER: engine, NO_WORKER: '1' },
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

test.describe('Nettleserprøve @gate', () => {
  test.describe.configure({ retries: 0 });
  test.beforeAll(async () => {
    const { code, log } = await node('seed', 'chromium', 1);
    expect(code, log).toBe(0);
  });
  for (const engine of ['chromium', 'webkit']) {
    test(`${engine} skjema-utlogget`, async () => {
      test.setTimeout(7 * 60_000);
      const { code, log } = await node('skjema-utlogget', engine, 6);
      await test.info().attach('logg', { body: log, contentType: 'text/plain' });
      expect(code, log.split('\n').filter((line) => /^FEIL|Error/.test(line.trim())).join('\n')).toBe(0);
    });
  }
});
