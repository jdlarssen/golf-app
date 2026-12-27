import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

type Proof = { name: string; about: string; minutes: number; noWorker?: true };
/** Calls the start sweep, which takes every round in the database that is due. So it runs in both engines before the rest. */
const FIRST: readonly Proof[] = [{ name: 'cupstart', about: 'en cuprunde som ikke kan starte, gir ett varsel', minutes: 4 }];
/** Makes two more players friends, so it runs after the rest. */
const LAST: readonly Proof[] = [{ name: 'varsler', about: 'et slag gir varsel én gang per runde', minutes: 6 }];
/**
 * The browser proofs, one test per script in this folder. They run in the e2e
 * job (@gate) against `next start` and the local database of the run. A proof is
 * a plain node script so that it also runs against a preview and the shared test
 * database. Green here never sets `staging-verified` (docs/staging-testing.md).
 */
const PROOFS: readonly Proof[] = [
  { name: 'gv', about: 'gamle verdier PR 1: profilen og tilbake-knappen', minutes: 4 },
  { name: 'gv2', about: 'gamle verdier PR 1: skjemaene viser det som er lagret', minutes: 7 },
  { name: 'gv3', about: 'gamle verdier PR 2 og nedtellingen: åtte forløp', minutes: 10 },
  { name: 'gv4', about: 'gamle verdier PR 3: to arrangører i samme cup', minutes: 8 },
  { name: 'rail', about: 'tallrekka med to faner', minutes: 5 },
  { name: 'avslutt', about: 'avslutt-sidene, adminsiden og ligarunden (bilder til #3220)', minutes: 4 },
  { name: 'slag-avslag', about: 'slag serveren avviser, og en spiller som trekker seg', minutes: 8, noWorker: true },
  { name: 'slag-varsler', about: 'varslene om slag som ikke kom med på kortet', minutes: 8, noWorker: true },
  { name: 'slag-cupmatch', about: 'en cupmatch som leser et rundekort', minutes: 8, noWorker: true },
  { name: 'tavle', about: 'to åpne tavler mens slag kommer inn', minutes: 8 },
  { name: 'matchplay-tavle', about: 'tavla i fourball og foursomes utenfor en cup', minutes: 4 },
  { name: 'to-varsler', about: 'to varsler samtidig på den minste telefonen', minutes: 8, noWorker: true },
  { name: 'minicup-nett', about: 'minicupen på nettet: hull, scorekort, stilling og resultat', minutes: 8 },
  { name: 'resultat-topp', about: 'toppen på resultatsiden i tre formater', minutes: 8 },
  { name: 'foring', about: 'føringslenken fra åpning til levering, også når et slag blir avslått', minutes: 7 },
  { name: 'utlogging', about: 'tilbake-knappen etter utlogging, med og uten nettleserens lager', minutes: 6 },
  { name: 'skjema', about: 'spørreskjemaet som åpner seg selv én gang', minutes: 6, noWorker: true },
  { name: 'valg-mangler', about: 'levering når et hull mangler Wolf- eller bingovalget', minutes: 6 },
  { name: 'cup-delt', about: 'splittet cup-dag fra oppsettet til resultatet', minutes: 6 },
  { name: 'cup-rundekort', about: 'fire cupmatcher som leser ett rundekort', minutes: 6 },
  { name: 'forespoersler', about: 'forespørsler om å bli med: trekke, avslag, kaptein med lag, sent svar og start', minutes: 6 },
  { name: 'personvern', about: 'personvernsiden, siden om sletting, og slettingen av en egen konto', minutes: 6 },
  { name: 'sletting', about: 'en konto som slettes midt i en runde med felles ball', minutes: 6 },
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
  for (const { engine, name, about, minutes, noWorker } of [...inBoth(FIRST), ...inBoth(PROOFS), ...inBoth(LAST)]) {
    test(`${engine} ${name}: ${about}`, async () => {
      test.setTimeout((minutes + 1) * 60_000);
      const { code, log } = await node(name, engine, minutes, noWorker);
      await test.info().attach('logg', { body: log, contentType: 'text/plain' });
      expect(code, log.split('\n').filter((line) => /^(FEIL|STOPPET)|Error/.test(line.trim())).join('\n')).toBe(0);
    });
  }
});
