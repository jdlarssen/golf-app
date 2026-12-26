// Shared helpers for the app proofs. A proof is a plain node script: it drives the
// app in an Android emulator through adb, puts its pictures in OUT, and ends with
// code 1 when a point is wrong. People, database and points come from ../lib.mjs.
//
// Only the database of the run is allowed. The phone reaches it at 10.0.2.2. Never
// print a key or a password: the log and the pictures are public.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { cast, check, db, end, isLocal, must, note, out } from '../lib.mjs';

export { cast, check, db, end, must, note, out };

if (!isLocal) throw new Error('An app proof runs on a local database only (127.0.0.1).');
for (const name of ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_WEB_BASE_URL', 'BASE']) {
  const host = new URL(process.env[name] ?? '').hostname;
  if (!['10.0.2.2', 'localhost'].includes(host)) throw new Error(`${name} may not point at ${host}`);
}

const APP = 'no.tornygolf.dev';
const ADB = process.env.ANDROID_HOME ? `${process.env.ANDROID_HOME}/platform-tools/adb` : 'adb';
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const plain = (s) => s.replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&#10;', '\n').replaceAll('&amp;', '&');

/** A password for one player, good for this run. It is returned, never printed. */
export async function passordFor(userId) {
  const password = randomBytes(12).toString('hex');
  must(await db.auth.admin.updateUserById(userId, { password }));
  return password;
}

/** One phone. `target` is a testID, or `{ text }` for a line that contains the text. */
export function telefon(serial = 'emulator-5554') {
  // The arguments may hold a password, so an error never repeats them.
  const adb = (args, options = {}) => {
    try {
      return execFileSync(ADB, ['-s', serial, ...args], { timeout: 30000, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], ...options });
    } catch (e) {
      throw new Error(`adb ${args[0]} stopped (${e.code ?? e.status ?? e.signal})`);
    }
  };
  const shell = (line, timeout = 30000) => adb(['shell', line], { timeout }).toString();

  /** What stands on the screen now. Empty while the screen moves: uiautomator waits for rest. */
  const nodes = () => {
    let xml = '';
    try { xml = shell('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml 2>/dev/null; true'); } catch { return []; }
    return [...xml.matchAll(/<node ([^>]*?)\/?>/g)].map(([, line]) => {
      const a = Object.fromEntries([...line.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, plain(v)]));
      const [x1, y1, x2, y2] = (a.bounds?.match(/-?\d+/g) ?? [0, 0, 0, 0]).map(Number);
      return { id: a['resource-id'] ?? '', text: a.password === 'true' ? '' : a.text || a['content-desc'] || '', app: a.package, x: (x1 + x2) / 2, y: (y1 + y2) / 2, seen: x2 > x1 && y2 > y1 };
    });
  };
  const hit = (target) => (n) => n.seen && (typeof target === 'string' ? n.id === target : n.text.includes(target.text));
  const name = (target) => (typeof target === 'string' ? target : `«${target.text}»`);

  /** The system may put a window of its own on top. It is answered, and said out loud. */
  const clearSystemWindow = (all) => {
    const button = all.find((n) => n.seen && (n.id.endsWith(':id/permission_deny_button') || n.id === 'android:id/aerr_wait'));
    if (!button) return false;
    console.log(`  systemvindu: ${all.filter((n) => n.text).map((n) => n.text).join(' | ').slice(0, 200)}`);
    shell(`input tap ${button.x} ${button.y}`);
    return true;
  };

  /** Waits for the first of several targets, and gives back which one it was. */
  const ventEn = async (targets, seconds = 30) => {
    const until = Date.now() + seconds * 1000;
    do {
      const all = nodes();
      for (const target of targets) {
        const node = all.find(hit(target));
        if (node) return { target, node };
      }
      clearSystemWindow(all);
      await wait(700);
    } while (Date.now() < until);
    throw new Error(`Did not see ${targets.map(name).join(' or ')} in ${seconds} seconds`);
  };
  const vent = async (target, seconds) => (await ventEn([target], seconds)).node;

  const phone = {
    shell, nodes, vent, ventEn,
    ser: (target) => nodes().some(hit(target)),
    tekst: () => nodes().filter((n) => n.seen && n.text).map((n) => n.text).join('\n'),
    trykk: async (target, seconds) => { const n = await vent(target, seconds); shell(`input tap ${n.x} ${n.y}`); },
    hold: async (target, ms) => { const n = await vent(target); shell(`input swipe ${n.x} ${n.y} ${n.x} ${n.y} ${ms}`); },
    /** Letters, digits and @ . + - _ only: the line passes through two shells. */
    skriv: async (target, text) => {
      if (!/^[\w@.+-]+$/.test(text)) throw new Error('skriv() takes letters, digits and @ . + - _ only');
      await phone.trykk(target);
      await wait(500);
      shell(`input text '${text}'`);
      await wait(500);
    },
    /** Scrolls down until the target is on the screen. */
    rull: async (target, times = 8) => {
      for (let i = 0; i <= times; i++) {
        if (phone.ser(target)) return true;
        shell('input swipe 540 1700 540 900 400');
        await wait(900);
      }
      return false;
    },
    bilde: (file) => writeFileSync(`${out}/${file}.png`, adb(['exec-out', 'screencap', '-p'])),

    /** Empties the app and starts it. Metro is on the machine that runs the emulator. */
    start: async () => {
      const prefs = '<map><string name="debug_http_host">10.0.2.2:8081</string><boolean name="js_dev_mode_debug" value="false" /><boolean name="js_minify_debug" value="false" /></map>';
      shell(`pm clear ${APP}`);
      shell(`run-as ${APP} mkdir -p shared_prefs`);
      adb(['shell', `run-as ${APP} sh -c 'cat > shared_prefs/${APP}_preferences.xml'`], { input: prefs, stdio: ['pipe', 'pipe', 'pipe'] });
      for (const kind of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) shell(`settings put global ${kind} 0`);
      shell(`am start -W -n ${APP}/.MainActivity`, 120000);
    },

    /** Signs in with e-mail and password, answers what stands before Home, and stops on Home. */
    loggInn: async (email, password) => {
      await vent('login-heading', 180);
      phone.bilde('innlogging');
      await phone.hold('login-heading', 2500);
      await vent('password-input');
      await phone.skriv('email-input', email);
      check('adressen kom inn i feltet', nodes().find(hit('email-input'))?.text, email);
      await phone.skriv('password-input', password);
      await phone.trykk('password-login-button');
      // The screens that may stand before Home, and the button that leads on.
      const doors = { 'terms-screen': 'terms-accept', 'ai-consent-screen': 'ai-consent-no', 'new-version-sheet': 'new-version-later' };
      for (let n = 0; n < 5; n++) {
        const { target } = await ventEn(['home-date', ...Object.keys(doors), 'home-error', 'login-error'], 60);
        if (target === 'home-date') return;
        if (target.endsWith('-error')) throw new Error(`Stopped at ${target}: ${phone.tekst().replaceAll(email, '<adresse>').slice(0, 300)}`);
        console.log(`  før Hjem: ${target}`);
        phone.bilde(`for-hjem-${target}`);
        await phone.rull(doors[target]);
        await phone.trykk(doors[target]);
        await wait(1500);
      }
      throw new Error('Home did not come after five screens');
    },

    /** The last picture and every word on the screen, for whoever reads a red proof. */
    siste: () => {
      for (const keep of [() => phone.bilde('siste'), () => writeFileSync(`${out}/siste.txt`, nodes().filter((n) => n.seen && (n.id || n.text)).map((n) => `${n.id}\t${n.text}`).join('\n'))]) {
        try { keep(); } catch (e) { console.log(`  ${e.message}`); }
      }
    },
  };
  return phone;
}
