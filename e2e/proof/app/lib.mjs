// Shared helpers for the app proofs. A proof is a plain node script: it drives the
// app in an Android emulator through adb, puts its pictures in OUT, and ends with
// code 1 when a point is wrong. People, database and points come from ../lib.mjs.
//
// Only the database of the run is allowed. The phone reaches it at 10.0.2.2. Never
// print a key or a password: the log and the pictures are public.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { cast, check, db, end, finish, isLocal, must, note, out, tee } from '../lib.mjs';

export { cast, check, db, end, finish, must, note, out };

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

/** Reads until `done` likes what it got, or the time is up. Gives back the last answer. */
export async function til(read, done, seconds = 30) {
  for (const until = Date.now() + seconds * 1000; ; await wait(700)) {
    const got = await read();
    if (done(got) || Date.now() > until) return got;
  }
}

/** A round under way that Kari arranges, with everyone in one flight. The proof finishes it. */
export async function runde(name, players, by) {
  const t = await tee(); const at = new Date().toISOString();
  const id = must(await db.from('games').insert({
    name: `TEST-${name}-${Date.now()}`, course_id: t.course_id, tee_box_id: t.id, status: 'active', started_at: at, created_by: by.id,
    game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo',
  }).select('id').single()).id;
  must(await db.from('game_players').insert(players.map((u) => ({ game_id: id, user_id: u.id, flight_number: 1, course_handicap: 18, accepted_at: at }))).select('user_id'));
  return id;
}
/** The strokes in the database, or undefined. */
export const slag = async (game, user, hole) =>
  must(await db.from('scores').select('strokes').eq('game_id', game).eq('user_id', user.id).eq('hole_number', hole).maybeSingle())?.strokes;

/**
 * Keeps one kind of call from the app waiting (treg-tjener.mjs). `after`: the website has done its work, and only the
 * answer waits. The app gives up after 15 seconds, so let go before that.
 */
export async function hold(method, path, side = 'before') {
  const ask = async (url, body) => (await fetch(`http://127.0.0.1:3002${url}`, body ? { method: 'POST', body: JSON.stringify(body) } : {})).json();
  const { id } = await ask('/hold', { method, path, side });
  return {
    /** Waits until the app has made the call. */
    caught: async (seconds = 20) => {
      for (const until = Date.now() + seconds * 1000; Date.now() < until; await wait(100)) if ((await ask('/holds'))[id].caught > 0) return true;
      throw new Error(`The app did not ask for ${method} ${path.split('/').at(-1)}`);
    },
    release: () => ask('/release', { id }),
  };
}

/** One phone. `target` is a testID, or `{ text }` for a line that contains the text. `navn` goes first in its file names. */
export function telefon(serial = 'emulator-5554', navn = '', { stopWhenGone = false } = {}) {
  let size = { w: 1080, h: 2400, bar: 126 };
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
      return { id: a['resource-id'] ?? '', text: a.password === 'true' ? '' : a.text || a['content-desc'] || '', app: a.package, x1, y1, x2, y2, x: (x1 + x2) / 2, y: (y1 + y2) / 2, seen: x2 > x1 && y2 > y1, on: a.selected === 'true' || a.checked === 'true', enabled: a.enabled === 'true' };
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

  /** What is typed into the phone, so it can be taken out of the log. One or two characters are no secret, and stand everywhere. */
  const typed = new Set();
  const clean = (text) => [...typed].reduce((all, word) => all.replaceAll(word, '<typed>'), text).replace(/eyJ[\w.-]+/g, '<token>').replace(/sb_(publishable|secret)_[\w-]+/g, '<key>');
  /** The phone's whole log: the app, its JavaScript, crashes, and what the system did to the app (events). */
  const keepLog = (file) => {
    try {
      const log = adb(['logcat', '-d', '-v', 'threadtime', '-b', 'main,system,crash,events'], { timeout: 60000 }).toString();
      writeFileSync(`${out}/${navn}telefon-${file}.txt`, clean(log));
    } catch (e) { console.log(`  ${e.message}`); }
  };

  /** Android's own account of why the app's processes ended, newest first. */
  const exits = () => shell(`dumpsys activity exit-info ${APP}`);
  /** Writes out what the phone has noted since last time about why the app ended, also when the proof ended it. */
  const told = new Set();
  const tellExits = (when) => {
    try {
      const fresh = exits().split('ApplicationExitInfo #').slice(1)
        .map((part) => part.replace(/^\d+:/, '').split('\n').map((l) => l.trim()).filter(Boolean).join(' ').slice(0, 320))
        .filter((line) => !told.has(line));
      for (const line of fresh.length ? fresh : ['ingen ny oppføring']) {
        if (line !== 'ingen ny oppføring') told.add(line);
        console.log(`  utgang (${when}): ${line}`);
      }
    } catch (e) { console.log(`  utgang (${when}): ikke lest, ${e.message}`); }
  };
  /** The reports of crashes in machine code. The parts that show memory are left out. */
  const tombstones = () => shell("su 0 sh -c 'cd /data/tombstones && ls -la && for f in $(ls -t | grep -v pb | head -3); do echo \"== $f\"; sed \"/^memory near/,\\$d\" $f | head -150; done'", 60000);
  /** All that can tell a crash in machine code, a stop by Android and a close by the app from each other. */
  const keepTraces = (file) => {
    const parts = {
      'process id now (empty: no process)': () => shell(`pidof ${APP} || true`),
      'exit-info': exits,
      tombstones,
      'crash buffer': () => shell('logcat -d -v threadtime -b crash | tail -300', 60000),
      activities: () => shell('dumpsys activity activities | head -80'),
      memory: () => shell('cat /proc/meminfo | head -8; dumpsys activity lru | head -30'),
    };
    let text = '';
    for (const [title, read] of Object.entries(parts)) {
      try { text += `\n##### ${title}\n${read()}\n`; } catch (e) { text += `\n##### ${title}\nNOT READ: ${e.message}\n`; }
    }
    writeFileSync(`${out}/${navn}android-${file}.txt`, clean(text));
    try { phone.bilde(file); } catch (e) { console.log(`  ${e.message}`); }
    keepLog(file);
  };

  /**
   * The app went away by itself: that is a red point, never a retry in silence. What the phone says about
   * it is written out, and the app is opened again so the rest of the proof can still be read.
   */
  let gone = 0;
  const appIsGone = async () => {
    check('appen holder seg på skjermen', false, true);
    tellExits('appen forsvant');
    keepTraces('forsvant');
    if (stopWhenGone) throw new Error('The app went away');
    try {
      const lines = shell('logcat -d -v time -s ActivityManager:I ActivityTaskManager:I Zygote:I DEBUG:V libc:F lowmemorykiller:I AndroidRuntime:E ReactNative:W').split('\n');
      for (const line of lines.filter((l) => / (DEBUG|libc|lowmemorykiller|AndroidRuntime|Zygote)/.test(l) || /[A-Z]\/(DEBUG|libc|lowmemorykiller|AndroidRuntime|Zygote)/.test(l) || l.includes(APP)).slice(-40)) console.log(`  telefonen: ${line.slice(0, 220)}`);
    } catch (e) { console.log(`  ${e.message}`); }
    await phone.apne();
  };

  /** Waits for the first of several targets, and gives back which one it was. */
  const ventEn = async (targets, seconds = 30) => {
    const until = Date.now() + seconds * 1000;
    do {
      const all = nodes();
      gone = all.some((n) => n.app?.startsWith('com.android.launcher')) ? gone + 1 : 0;
      if (gone === 4) await appIsGone();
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
    shell, nodes, vent, ventEn, exits, tombstones,
    ser: (target) => nodes().some(hit(target)),
    /** The words inside a target, also those in the views it is made of. */
    tekstI: (target) => {
      const all = nodes(); const box = all.find(hit(target));
      return box ? all.filter((n) => n.seen && n.text && n.x1 >= box.x1 && n.x2 <= box.x2 && n.y1 >= box.y1 && n.y2 <= box.y2).map((n) => n.text).join(' ') : '';
    },
    tekst: () => nodes().filter((n) => n.seen && n.text).map((n) => n.text).join('\n'),
    trykk: async (target, seconds) => {
      const n = await vent(target, seconds);
      // A tap there would hit the phone's own buttons, and Home puts the app away.
      if (n.app === APP && n.y > size.h - size.bar) throw new Error(`${name(target)} lies behind the phone's buttons: scroll first`);
      shell(`input tap ${n.x} ${n.y}`);
    },
    hold: async (target, ms) => { const n = await vent(target); shell(`input swipe ${n.x} ${n.y} ${n.x} ${n.y} ${ms}`); },
    /** Letters, digits and @ . + - _ only: the line passes through two shells. */
    skriv: async (target, text) => {
      if (!/^[\w@.+-]+$/.test(text)) throw new Error('skriv() takes letters, digits and @ . + - _ only');
      if (text.length > 2) typed.add(text);
      await phone.trykk(target);
      await wait(500);
      shell(`input text '${text}'`);
      await wait(500);
    },
    /**
     * Scrolls down until the whole target stands above the phone's own buttons (48 dp). With the keyboard up
     * the swipe must start above it (`from` 0.5): a swipe on the keyboard does not move the page.
     */
    rull: async (target, times = 8, from = 0.7) => {
      for (let i = 0; i <= times; i++) {
        const node = nodes().find(hit(target));
        if (node && node.y2 <= size.h - size.bar) return true;
        shell(`input swipe ${size.w / 2} ${size.h * from} ${size.w / 2} ${size.h * (from - 0.3)} 400`);
        await wait(900);
      }
      return false;
    },
    /** The phone's own back button. */
    tilbake: async () => { shell('input keyevent 4'); await wait(900); },
    /** Puts the keyboard away if it is up. It comes back with the app when a field had the cursor. */
    tastaturNed: async () => { if (/mInputShown=true/.test(shell('dumpsys input_method | grep mInputShown || true'))) await phone.tilbake(); },
    /** Up to the top of the page again. */
    topp: async (times = 5) => {
      for (let i = 0; i < times; i++) { shell(`input swipe ${size.w / 2} ${size.h * 0.35} ${size.w / 2} ${size.h * 0.8} 250`); await wait(400); }
      await wait(600);
    },
    /** Empties a field and leaves the cursor in it. */
    tom: async (target) => {
      await phone.trykk(target);
      await wait(500);
      shell(`input keyevent 123 ${'67 '.repeat(30)}`);
      await wait(400);
    },
    /** A link to a page of the run's website, opened in the app, on top of what stands there. */
    lenke: async (path) => {
      if (!/^\/[\w/-]+$/.test(path)) throw new Error('lenke() takes a plain path only');
      shell(`am start -W -n ${APP}/.MainActivity -a android.intent.action.VIEW -d '${process.env.EXPO_PUBLIC_WEB_BASE_URL}${path}'`, 120000);
      await wait(1500);
    },
    /** The phone's Home button, then the app again. The app lives on behind, unlike in `apne`. `mens` runs while it is away. */
    bortOgTilbake: async (mens = async () => {}) => {
      const pid = shell(`pidof ${APP}`).trim();
      shell('input keyevent 3');
      const away = await til(() => nodes().some((n) => n.app?.startsWith('com.android.launcher')), Boolean, 15);
      if (!away) throw new Error('The app did not go to the background');
      await mens();
      shell(`am start -W -n ${APP}/.MainActivity`, 120000);
      if (shell(`pidof ${APP}`).trim() !== pid) throw new Error('The app was started again, it did not come back');
    },
    bilde: (file) => writeFileSync(`${out}/${navn}${file}.png`, adb(['exec-out', 'screencap', '-p'])),

    /** Empties the app and starts it on an ordinary phone: light, plain text, whole screen, with network. */
    start: async () => {
      // `localhost` is the cable (adb reverse), so Metro answers also when the phone has no network.
      const prefs = '<map><string name="debug_http_host">localhost:8081</string><boolean name="js_dev_mode_debug" value="false" /><boolean name="js_minify_debug" value="false" /></map>';
      adb(['reverse', 'tcp:8081', 'tcp:8081']);
      try { adb(['logcat', '-G', '16M']); } catch { console.log('  loggen på telefonen er like stor som før'); }
      shell(`pm clear ${APP}`);
      shell(`run-as ${APP} mkdir -p shared_prefs`);
      adb(['shell', `run-as ${APP} sh -c 'cat > shared_prefs/${APP}_preferences.xml'`], { input: prefs, stdio: ['pipe', 'pipe', 'pipe'] });
      for (const kind of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) shell(`settings put global ${kind} 0`);
      await phone.nett(true);
      await phone.skjerm();
      await phone.apne();
    },
    /** Starts the app again. What it had stored is still there. */
    apne: async () => {
      shell(`am force-stop ${APP}`);
      shell(`am start -W -n ${APP}/.MainActivity`, 120000);
      // After the start, so the reading does not move the time between the stop and the start.
      tellExits('før denne starten');
    },
    /** How the phone shows things. What is not named goes back to the ordinary. The app must be opened again after it. */
    skjerm: async ({ mork = false, skrift = 1, liten = false } = {}) => {
      size = liten ? { w: 720, h: 1280, bar: 96 } : { w: 1080, h: 2400, bar: 126 };
      shell(liten ? 'wm size 720x1280; wm density 320' : 'wm size reset; wm density reset');
      shell(`cmd uimode night ${mork ? 'yes' : 'no'}; settings put system font_scale ${skrift}`);
      await wait(1500);
    },
    /** The network of this phone only. The machine and the other phones keep theirs. */
    nett: async (on) => {
      shell(`cmd connectivity airplane-mode ${on ? 'disable' : 'enable'}`);
      const answers = () => shell('ping -c 1 -W 2 10.0.2.2 >/dev/null 2>&1 && echo yes || echo no').trim() === 'yes';
      if ((await til(answers, (yes) => yes === on, 40)) !== on) throw new Error(`The network did not go ${on ? 'on' : 'off'}`);
    },

    /** Signs in with e-mail and password, answers what stands before Home, and stops on Home or on one of `eller`. */
    loggInn: async (email, password, eller = []) => {
      await vent('login-heading', 180);
      phone.bilde('innlogging');
      await phone.hold('login-heading', 2500);
      await vent('password-input');
      await phone.skriv('email-input', email);
      check('adressen kom inn i feltet', nodes().find(hit('email-input'))?.text, email);
      await phone.skriv('password-input', password);
      await phone.trykk('password-login-button');
      return phone.tilHjem(email, eller);
    },
    /** Answers the screens that may stand before Home. Stops on Home, or on one of `eller`, and gives back which. */
    tilHjem: async (email = '', eller = []) => {
      const doors = { 'terms-screen': 'terms-accept', 'ai-consent-screen': 'ai-consent-no', 'new-version-sheet': 'new-version-later' };
      for (let n = 0; n < 5; n++) {
        const { target } = await ventEn([...eller, 'home-date', ...Object.keys(doors), 'home-error', 'login-error'], 60);
        if (target === 'home-date' || eller.includes(target)) return target;
        if (target.endsWith('-error')) throw new Error(`Stopped at ${target}: ${phone.tekst().replaceAll(email || ' ', ' ').slice(0, 300)}`);
        console.log(`  før Hjem: ${target}`);
        phone.bilde(`for-hjem-${target}`);
        await phone.rull(doors[target]);
        await phone.trykk(doors[target]);
        await wait(1500);
      }
      throw new Error('Home did not come after five screens');
    },
    /** From Home to the hole the big card leads to: the first one without the player's strokes. */
    tilHull: async () => {
      // The card comes a little after the date. On a small screen it may stand below the edge.
      await vent('home-hero-cta', 20).catch(() => phone.rull('home-hero-cta'));
      await phone.trykk('home-hero-cta');
      await vent('rail-dock', 60);
    },
    /** Chooses a player on the hole and presses a number. */
    for: async (user, strokes) => {
      const row = `flight-row-${user.id}`;
      await vent(row);
      // The numbers lie on top of the lowest rows until the hole is scrolled.
      for (let i = 0; i < 4; i++) {
        const all = nodes(); const dock = all.find(hit('rail-dock')); const at = all.find(hit(row));
        if (dock && at && at.y < dock.y1 - 20) break;
        shell(`input swipe ${size.w / 2} ${size.h * 0.45} ${size.w / 2} ${size.h * 0.3} 400`);
        await wait(900);
      }
      await phone.trykk(row);
      await wait(500);
      await phone.trykk(`rail-option-${strokes}`);
    },
    /** What the hole shows for a player, when it has become `strokes` or the time is up. */
    viser: async (user, strokes, seconds = 45) => til(() => phone.tekstI(`flight-row-${user.id}-score`), (text) => text.split(' ').includes(String(strokes)), seconds),

    /** The last picture and every word on the screen, for whoever reads a red proof. */
    siste: () => {
      tellExits('til slutt');
      keepTraces('siste');
      for (const keep of [() => writeFileSync(`${out}/${navn}siste.txt`, nodes().filter((n) => n.seen && (n.id || n.text)).map((n) => `${n.id}\t${n.text}`).join('\n'))]) {
        try { keep(); } catch (e) { console.log(`  ${e.message}`); }
      }
    },
  };
  return phone;
}

/** What the proofs of old values share: a part that stops is a red point, and the next one is still tried. */
export function deler(phone) {
  const now = (id) => til(() => phone.tekstI(id), (text) => text !== '', 10);
  const node = (id) => phone.nodes().find((n) => n.seen && n.id === id);
  const find = async (id, from) => {
    if (await phone.rull(id, 6, from)) return true;
    await phone.topp();
    return phone.rull(id, 10, from);
  };
  return {
    now, node, find,
    press: async (id) => { if (!(await find(id))) throw new Error(`${id} did not come into view`); await phone.trykk(id); },
    /** Is the choice on? Waits a little, for an answer from the server may be on its way. */
    valgt: (id, seconds = 20) => til(() => node(id)?.on ?? false, Boolean, seconds),
    /** Waits until the target says exactly this, and gives back what it said last. */
    sier: (id, want, seconds = 25) => til(() => phone.tekstI(id), (text) => text === want, seconds),
    /** Waits until the target is gone while `still` stands: an empty reading is not a target that went away. */
    borte: (id, still, seconds = 25) => til(() => { const all = phone.nodes().filter((n) => n.seen); return all.some((n) => n.id === still) && !all.some((n) => n.id === id); }, Boolean, seconds),
    part: async (title, run) => {
      try { await run(); } catch (e) {
        check(`${title}: kjørte til slutt`, e.message, true);
        try { phone.bilde(`stopp-${title}`); } catch (x) { console.log(`  ${x.message}`); }
        try { await phone.nett(true); } catch (x) { console.log(`  ${x.message}`); }
      }
    },
  };
}
