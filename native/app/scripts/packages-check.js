// native/app/scripts/packages-check.js
// #3041: er pakkene i `node_modules` de `package-lock.json` sier? Kjøres av
// begge butikkbyggene før de leser `app.config.ts`.
//
//   node scripts/packages-check.js <appmappa>
//
// En `git pull` henter en ny låsefil, men ikke pakkene. Da bygger skriptet med
// gamle pakker, eller stopper et stykke ut i bygget med en feil som ikke sier
// hvorfor. npm skriver hva som er installert i `node_modules/.package-lock.json`,
// så de to filene kan sammenlignes uten nett.
/* eslint-disable @typescript-eslint/no-require-imports -- kjøres av node uten bygging, som `withUploadSigning.js` */
const { existsSync, lstatSync, readFileSync } = require('fs');
const { join } = require('path');

const appDir = process.argv[2];
const read = (...path) => JSON.parse(readFileSync(join(appDir, ...path), 'utf8')).packages;

function stop(why) {
  console.error(`${why}\nKjør dette, og start bygget på nytt:\n  cd ${appDir} && npm ci`);
  process.exit(1);
}

const locked = read('package-lock.json');
// `npm ci` tømmer mappa lenken peker på, og den hører til en annen kopi av repoet.
if (lstatSync(join(appDir, 'node_modules'), { throwIfNoEntry: false })?.isSymbolicLink()) {
  console.error('node_modules er en lenke. Fjern lenken før npm ci.');
  process.exit(1);
}
if (!existsSync(join(appDir, 'node_modules', '.package-lock.json'))) {
  stop('Ingen pakker er installert i native/app.');
}
const installed = read('node_modules', '.package-lock.json');

const wrong = [];
for (const [path, { version, optional }] of Object.entries(locked)) {
  if (path === '') continue;
  const name = path.split('node_modules/').at(-1);
  const found = installed[path];
  // npm hopper over en valgfri pakke som er laget for et annet system.
  if (!found && !optional) wrong.push(`${name} mangler (låst: ${version})`);
  if (found && found.version !== version) wrong.push(`${name} ${found.version} (låst: ${version})`);
}
for (const [path, { version }] of Object.entries(installed)) {
  if (!locked[path]) wrong.push(`${path.split('node_modules/').at(-1)} ${version} (ikke låst)`);
}
if (wrong.length > 0) {
  const more = wrong.length > 5 ? `\n  … og ${wrong.length - 5} til` : '';
  stop(`Pakkene i native/app er ikke de package-lock.json sier:\n  ${wrong.slice(0, 5).join('\n  ')}${more}`);
}
console.log('Pakkene i native/app er de package-lock.json sier.');
