// native/app/scripts/privacy-proof.test.js
// #2561: personvern-reglene i iOS-beviset (`privacy-proof.sh`).
//
// Arkivet 1.2.0 (5) manglet to ting: teksten for å skrive til Bilder (uten den
// skjuler iOS lagre-handlingen i delearket, og appen krasjer ikke) og DiskSpace
// i personvernmanifestet (Apples required-reason-krav; ITMS-91053 kan komme som
// e-post etter opplasting, og tidligere bygg kom gjennom uten), og Info.plist stod på
// engelsk som språk. Fem ting må stå:
//
//  1. **Tillatelsesteksten må finnes** i Info.plist, og ikke være tom.
//  2. **DiskSpace må stå i app-manifestet** med minst én grunnkode når binærene
//     importerer disk-API-er. Mangler den, er det FAIL.
//  3. **Importerer binærene ingenting, er DiskSpace ikke påkrevd.** Regelen
//     skal ikke kreve en erklæring appen ikke har bruk for.
//  4. **Fail-closed:** en fil som ikke er en plist gir FAIL, aldri PASS (også for
//     språkregelen, `locale_rules`).
//  5. **Norsk språk:** `nb` som utviklingsregion og i lokaliseringene, ellers FAIL.
//
// Hver FAIL-test bryter bare én regel, og sjekker at meldingen handler om den.
// Reglene sources og kjøres i bash som i beviset, med `say`/`pass`/`fail` slik
// `store-build-proof.sh` definerer dem. Plist-ene leses med python3
// (`plistlib`), fordi CI kjører på ubuntu-latest uten plutil.
import { spawnSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const LIB = join(__dirname, 'privacy-proof.sh');

let tmp;
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'privacy-'));
});
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const plist = (body) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "https://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>${body}</dict></plist>`;

const INFO_WITH_TEXT = plist(
  '<key>NSPhotoLibraryAddUsageDescription</key><string>Tørny lagrer bildet du deler i Bilder.</string>'
);
const INFO_EMPTY_TEXT = plist('<key>NSPhotoLibraryAddUsageDescription</key><string>  </string>');
const INFO_NONE = plist('<key>CFBundleIdentifier</key><string>no.tornygolf.app</string>');

const apiType = (category, reasons) =>
  `<dict><key>NSPrivacyAccessedAPIType</key><string>${category}</string>` +
  `<key>NSPrivacyAccessedAPITypeReasons</key><array>${reasons.map((r) => `<string>${r}</string>`).join('')}</array></dict>`;
const manifest = (...types) => plist(`<key>NSPrivacyAccessedAPITypes</key><array>${types.join('')}</array>`);

const FILE_TIMESTAMP = apiType('NSPrivacyAccessedAPICategoryFileTimestamp', ['C617.1']);
const DISK_SPACE = apiType('NSPrivacyAccessedAPICategoryDiskSpace', ['E174.1']);
const DISK_SPACE_NO_REASON = apiType('NSPrivacyAccessedAPICategoryDiskSpace', []);

function write(name, contents) {
  const file = join(tmp, name);
  writeFileSync(file, contents);
  return file;
}

const HARNESS = `set -euo pipefail
export LC_ALL=C
PASS=0
FAIL=0
say()  { printf '%s\\n' "$*"; }
pass() { PASS=$((PASS + 1)); say "PASS  $*"; }
fail() { FAIL=$((FAIL + 1)); say "FAIL  $*"; }
. "$1"
privacy_rules "$2" "$3" "$4" "$5"
printf 'TOTAL %s %s\\n' "$PASS" "$FAIL"`;

function rules(info, privacy, imports) {
  const result = spawnSync('bash', ['-c', HARNESS, 'bash', LIB, info, privacy, imports, '9'], { encoding: 'utf8' });
  const lines = result.stdout.split('\n').filter(Boolean);
  const total = lines.find((l) => l.startsWith('TOTAL '));
  const [pass, fail] = total ? total.split(' ').slice(1).map(Number) : [NaN, NaN];
  return {
    status: result.status,
    pass,
    fail,
    passes: lines.filter((l) => l.startsWith('PASS  ')),
    fails: lines.filter((l) => l.startsWith('FAIL  ')),
  };
}

describe('privacy_rules', () => {
  it('gir to PASS når teksten står og DiskSpace er oppgitt, og skriver grunnkoden', () => {
    const r = rules(write('info-ok.plist', INFO_WITH_TEXT), write('pm-ok.plist', manifest(FILE_TIMESTAMP, DISK_SPACE)), 'yes');
    expect(r.status).toBe(0);
    expect(r.fail).toBe(0);
    expect(r.passes).toEqual([
      'PASS  NSPhotoLibraryAddUsageDescription står i Info.plist',
      'PASS  PrivacyInfo oppgir NSPrivacyAccessedAPICategoryDiskSpace (E174.1); 9 binærer skannet',
    ]);
  });

  it.each([
    ['mangler', INFO_NONE],
    ['er tom', INFO_EMPTY_TEXT],
  ])('gir FAIL når tillatelsesteksten %s', (_label, info) => {
    const r = rules(write('info-bad.plist', info), write('pm-ok2.plist', manifest(DISK_SPACE)), 'yes');
    expect(r.fail).toBe(1);
    expect(r.fails[0]).toContain('NSPhotoLibraryAddUsageDescription mangler');
    expect(r.passes[0]).toContain('DiskSpace');
  });

  it('gir FAIL når DiskSpace mangler og binærene importerer disk-API-er', () => {
    const r = rules(write('info-ok3.plist', INFO_WITH_TEXT), write('pm-none.plist', manifest(FILE_TIMESTAMP)), 'yes');
    expect(r.fail).toBe(1);
    expect(r.fails[0]).toContain('DiskSpace');
    expect(r.fails[0]).not.toContain('NSPhotoLibraryAddUsageDescription');
    expect(r.passes[0]).toContain('NSPhotoLibraryAddUsageDescription');
  });

  it('krever ikke DiskSpace når binærene ikke importerer disk-API-er', () => {
    const r = rules(write('info-ok4.plist', INFO_WITH_TEXT), write('pm-none2.plist', manifest(FILE_TIMESTAMP)), 'no');
    expect(r.fail).toBe(0);
    expect(r.passes[1]).toContain('ikke påkrevd');
    expect(r.passes[1]).toContain('9 skannet');
  });

  it('gir FAIL for DiskSpace uten grunnkode', () => {
    const r = rules(write('info-ok5.plist', INFO_WITH_TEXT), write('pm-empty.plist', manifest(DISK_SPACE_NO_REASON)), 'yes');
    expect(r.fail).toBe(1);
    expect(r.fails[0]).toContain('uten grunnkode');
  });

  it('er fail-closed når filene ikke er plist: én FAIL per regel, ingen PASS', () => {
    const junk = write('junk.xml', 'dette er ikke en plist\n');
    const r = rules(junk, junk, 'yes');
    expect(r.status).toBe(0);
    expect(r.pass).toBe(0);
    expect(r.fail).toBe(2);
    expect(r.fails[0]).toMatch(/^FAIL {2}kunne ikke lese Info\.plist/);
    expect(r.fails[1]).toMatch(/^FAIL {2}kunne ikke lese PrivacyInfo\.xcprivacy/);
  });

  it('gir FAIL for en ukjent import-verdi i stedet for å gjette', () => {
    const r = rules(write('info-ok6.plist', INFO_WITH_TEXT), write('pm-ok6.plist', manifest(DISK_SPACE)), 'kanskje');
    expect(r.fails.join('\n')).toContain('ukjent verdi for disk-API-importer');
  });
});

// Uten denne sjekken står alt grønt også når kallet slettes fra beviset: det får
// bare to færre PASS (samme mønster som `bundle-proof.test.js`).
describe('store-build-proof.sh bruker personvern-reglene', () => {
  const text = readFileSync(join(__dirname, 'store-build-proof.sh'), 'utf8');

  it('sourcer privacy-proof.sh', () => {
    expect(text).toMatch(/^PRIVACY_PROOF_LIB=.*\/privacy-proof\.sh"$/m);
    expect(text).toMatch(/^\. "\$PRIVACY_PROOF_LIB"$/m);
  });

  it('kaller privacy_rules med Info.plist, app-manifestet og disk-API-svaret', () => {
    expect(text).toMatch(/^ {2}privacy_rules "\$PLIST" "\$APP\/PrivacyInfo\.xcprivacy" "\$disk_imports" "\$scanned"$/m);
  });

  it('teller disk-API-ene med disk_api_hits og kaller locale_rules, faceid_rules og location_rules', () => {
    expect(text).toMatch(/^ {4}n=\$\(disk_api_hits "\$DISK"\)$/m);
    expect(text).toMatch(/^ {2}locale_rules "\$PLIST"$/m);
    expect(text).toMatch(/^ {2}faceid_rules "\$PLIST"$/m);
    expect(text).toMatch(/^ {2}location_rules "\$PLIST"$/m);
  });
});

// `disk_api_hits` teller symboler i en `nm -u`-dump. Hele navnet må treffe.
describe('disk_api_hits', () => {
  const hits = (lines) => {
    const file = write('nm.txt', lines.map((l) => `                 U ${l}`).join('\n') + '\n');
    const result = spawnSync('bash', ['-c', '. "$1"; disk_api_hits "$2"', 'bash', LIB, file], { encoding: 'utf8' });
    return Number(result.stdout.trim());
  };

  it.each([
    '_statfs',
    '_fstatfs',
    '_statvfs',
    '_fstatvfs',
    '_getattrlist',
    '_NSFileSystemFreeSize',
    '_NSFileSystemSize',
    '_NSURLVolumeAvailableCapacityForImportantUsageKey',
    '_NSURLVolumeTotalCapacityKey',
  ])('teller %s', (symbol) => {
    expect(hits([symbol])).toBe(1);
  });

  it.each(['_statfs_foo', '_NSFileSystemNumber', '_mystatfs', '_NSURLVolumeNameKey', '_open', '_stat'])(
    'teller ikke %s',
    (symbol) => {
      expect(hits([symbol])).toBe(0);
    },
  );

  it('teller flere treff og en tom dump som 0', () => {
    expect(hits(['_open', '_statfs', '_fstatfs', '_close'])).toBe(2);
    const empty = write('nm-empty.txt', '');
    const result = spawnSync('bash', ['-c', '. "$1"; disk_api_hits "$2"', 'bash', LIB, empty], { encoding: 'utf8' });
    expect(result.stdout.trim()).toBe('0');
  });
});

// Språket appen oppgir: uten nb viser UIKit engelske systemtekster (#2561).
describe('locale_rules', () => {
  const run = (body) => {
    const file = write('locale.plist', plist(body));
    const harness = `set -euo pipefail
export LC_ALL=C
PASS=0
FAIL=0
say()  { printf '%s\\n' "$*"; }
pass() { PASS=$((PASS + 1)); say "PASS  $*"; }
fail() { FAIL=$((FAIL + 1)); say "FAIL  $*"; }
. "$1"
locale_rules "$2"`;
    const result = spawnSync('bash', ['-c', harness, 'bash', LIB, file], { encoding: 'utf8' });
    return result.stdout.split('\n').filter(Boolean);
  };
  const keys = (region, locs) =>
    `<key>CFBundleDevelopmentRegion</key><string>${region}</string><key>CFBundleLocalizations</key><array>${locs
      .map((l) => `<string>${l}</string>`)
      .join('')}</array>`;

  it('gir PASS for nb som region og lokalisering', () => {
    expect(run(keys('nb', ['nb']))).toEqual(['PASS  CFBundleDevelopmentRegion = nb og CFBundleLocalizations har nb']);
  });

  it('er fail-closed når fila ikke er en plist: én FAIL, ingen PASS', () => {
    const file = write('locale-junk.xml', 'dette er ikke en plist\n');
    const harness = `set -euo pipefail
export LC_ALL=C
say()  { printf '%s\\n' "$*"; }
pass() { say "PASS  $*"; }
fail() { say "FAIL  $*"; }
. "$1"
locale_rules "$2"`;
    const lines = spawnSync('bash', ['-c', harness, 'bash', LIB, file], { encoding: 'utf8' })
      .stdout.split('\n')
      .filter(Boolean);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^FAIL {2}kunne ikke lese Info\.plist/);
  });

  it.each([
    ['en som region', keys('en', ['nb'])],
    ['ingen nb i lokaliseringene', keys('nb', ['en'])],
    ['ingen lokaliseringer', '<key>CFBundleDevelopmentRegion</key><string>nb</string>'],
    ['ingen nøkler', '<key>CFBundleIdentifier</key><string>x</string>'],
  ])('gir FAIL for %s', (_label, body) => {
    const lines = run(body);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^FAIL {2}språket er ikke norsk/);
  });
});

// Tekstene for posisjon og bevegelse (#3041). `expo-location` har kode for begge, og
// Apple kan stoppe opplastingen (ITMS-90683) når en av tekstene mangler.
describe('location_rules', () => {
  const run = (contents) => {
    const file = write('location.plist', contents);
    const harness = `set -euo pipefail
export LC_ALL=C
pass() { printf 'PASS  %s\\n' "$*"; }
fail() { printf 'FAIL  %s\\n' "$*"; }
. "$1"
location_rules "$2"`;
    return spawnSync('bash', ['-c', harness, 'bash', LIB, file], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  };
  const LOCATION = '<key>NSLocationWhenInUseUsageDescription</key><string>Tørny bruker omtrentlig posisjon.</string>';
  const MOTION = '<key>NSMotionUsageDescription</key><string>Tørny bruker ikke bevegelsesdata.</string>';

  it('gir to PASS når begge tekstene står', () => {
    expect(run(plist(LOCATION + MOTION))).toEqual([
      'PASS  NSLocationWhenInUseUsageDescription står i Info.plist',
      'PASS  NSMotionUsageDescription står i Info.plist',
    ]);
  });

  it.each([
    ['bevegelse mangler', LOCATION, 'NSMotionUsageDescription'],
    ['bevegelse er tom', `${LOCATION}<key>NSMotionUsageDescription</key><string> </string>`, 'NSMotionUsageDescription'],
    ['posisjon mangler', MOTION, 'NSLocationWhenInUseUsageDescription'],
  ])('gir én FAIL når teksten for %s', (_label, body, key) => {
    const fails = run(plist(body)).filter((line) => line.startsWith('FAIL  '));
    expect(fails).toHaveLength(1);
    expect(fails[0]).toContain(`${key} mangler`);
    expect(fails[0]).toContain('ITMS-90683');
  });

  it('er fail-closed når fila ikke er en plist: én FAIL per tekst, ingen PASS', () => {
    const lines = run('dette er ikke en plist\n');
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line).toMatch(/^FAIL {2}kunne ikke lese Info\.plist/);
  });
});

// Teksten for Face ID (#2841): uten `NSFaceIDUsageDescription` krasjer appen første
// gang den spør på en iPhone med Face ID.
describe('faceid_rules', () => {
  const run = (info) => {
    const harness = `set -euo pipefail
export LC_ALL=C
say()  { printf '%s\\n' "$*"; }
pass() { say "PASS  $*"; }
fail() { say "FAIL  $*"; }
. "$1"
faceid_rules "$2"`;
    const result = spawnSync('bash', ['-c', harness, 'bash', LIB, info], { encoding: 'utf8' });
    return result.stdout.split('\n').filter(Boolean);
  };

  it('gir PASS når teksten står i Info.plist', () => {
    const file = write(
      'face-ok.plist',
      plist('<key>NSFaceIDUsageDescription</key><string>Tørny bruker Face ID til å låse opp appen når du har slått på låsen.</string>'),
    );
    expect(run(file)).toEqual(['PASS  NSFaceIDUsageDescription står i Info.plist']);
  });

  it.each([
    ['mangler', INFO_NONE],
    ['er tom', plist('<key>NSFaceIDUsageDescription</key><string>  </string>')],
    // Foto-teksten er ikke Face ID-teksten.
    ['bare foto-teksten står der', INFO_WITH_TEXT],
  ])('gir FAIL når teksten %s', (_label, info) => {
    const lines = run(write('face-bad.plist', info));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^FAIL {2}NSFaceIDUsageDescription mangler/);
  });

  it('er fail-closed når fila ikke er en plist: én FAIL, ingen PASS', () => {
    const lines = run(write('face-junk.xml', 'dette er ikke en plist\n'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^FAIL {2}kunne ikke lese Info\.plist/);
  });
});
