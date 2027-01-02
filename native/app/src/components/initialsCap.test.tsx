// #3044: initialene står i en sirkel med fast mål. Uten tak på skriften ble de kuttet
// av sirkelen. Testen leser koden, så et nytt navnemerke uten tak også blir funnet.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikken heises over importene */
import { render } from '@testing-library/react-native';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { textsInFixedBoxes } from '../test/fixedBoxes';
import { textsAbove } from '../test/textCaps';
import { DISC_TEXT_CAP } from '../theme';
import { TeamDisc } from './signup/TeamParts';

jest.mock('../supabase', () => require('../test/supabaseMock'));

const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [path] : [];
  });
}

/** Each innermost `<Text …>…</Text>` in the source, from the opening to the closing tag. */
function texts(source: string): string[] {
  return [...source.matchAll(/<Text\b(?:(?!<Text\b|<\/Text>)[\s\S])*<\/Text>/g)].map((match) => match[0]);
}

/** Initials of a person: `nameInitials(…)`, `x.initials`, `{initials …}`, `{cell.initial}`. */
const INITIALS = /nameInitials\(|initialsOf\(|[iI]nitials\b(?!Text)|\.initial\b/;
const HAS_CAP = /maxFontSizeMultiplier=|allowFontScaling=\{false\}/;

it('initialene i et navnemerke har alltid et tak på skriften', () => {
  const found = files(SRC).flatMap((path) =>
    texts(readFileSync(path, 'utf8'))
      .filter((text) => INITIALS.test(text))
      .map((text) => ({ where: relative(SRC, path), text })),
  );
  // Testen skal ikke bli grønn av at søket slutter å treffe.
  expect(found.length).toBeGreaterThan(20);
  expect(found.filter(({ text }) => !HAS_CAP.test(text)).map(({ where, text }) => `${where}: ${text.replace(/\s+/g, ' ').slice(0, 90)}`)).toEqual([]);
});

/** A text that is only a sign: +, −, ✓, ✕ or ×. */
const SIGN = />\s*(?:[+−✓✕×]|\{(?:glyph|sign)\}|\{[^{}]*'−' : '\+'\})\s*<\/Text>$/;
/** The sign stands in a row that grows with the text, so it is never cut. */
const GROWS = ['SyncLab.tsx', 'components/SettingRow.tsx', 'components/create/PlayersStep.tsx', 'components/signup/FriendPicker.tsx'];
/** Changed on its own, not with the rest of the app. */
const LATER = ['screens/Login.tsx'];

// #3199: pluss, minus og haken falt ut av sirkelen med største skrift.
it('et tegn i en rute med fast mål har alltid et tak på skriften', () => {
  const found = files(SRC).flatMap((path) =>
    texts(readFileSync(path, 'utf8'))
      .filter((text) => SIGN.test(text))
      .map((text) => ({ where: relative(SRC, path), text })),
  );
  expect(found.length).toBeGreaterThan(14);
  expect(found.filter(({ where, text }) => !HAS_CAP.test(text) && ![...GROWS, ...LATER].includes(where)).map(({ where }) => where)).toEqual([]);
});

// #3199: tallet i medaljen falt ut av sirkelen. Søket over ser etter tegn, ikke etter tall fra data.
it('en tekst i en rute med fast bredde og høyde har alltid et tak på skriften', () => {
  const found = files(SRC).flatMap((path) =>
    textsInFixedBoxes(readFileSync(path, 'utf8')).map((text) => ({ ...text, where: relative(SRC, path) })),
  );
  expect(found.length).toBeGreaterThan(50);
  expect(found.filter(({ where, capped }) => !capped && !LATER.includes(where)).map(({ where, line, text }) => `${where}:${line} ${text}`)).toEqual([]);
});

// #3199: slagene uten sirkel ble kuttet i siden, og «+1» ble delt. Kolonnen har fast bredde, men ingen høyde.
it('hull for hull har ingen tekst uten tak i en kolonne med fast bredde', () => {
  const found = files(join(SRC, 'components/holes')).flatMap((path) =>
    textsInFixedBoxes(readFileSync(path, 'utf8'), ['width']).map((text) => ({ ...text, where: relative(SRC, path) })),
  );
  expect(found.length).toBeGreaterThan(5);
  expect(found.filter(({ capped }) => !capped).map(({ where, line, text }) => `${where}:${line} ${text}`)).toEqual([]);
});

// Lagskiva får bokstavene som `label`, så søket over ser dem ikke.
it.each(['lg', 'md', 'sm'] as const)('lagskiva (%s) og kapteinmerket har samme tak', async (size) => {
  await render(<TeamDisc kind="other" label="MW" size={size} captain ground="white" testID="disc" />);
  expect(textsAbove('disc', DISC_TEXT_CAP)).toEqual([]);
});
