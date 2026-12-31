import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react-native';
import { TITLE_TEXT_CAP } from '../theme';
import { HistoryTitle } from './history/HistoryTitle';
import { PageTitle } from './PageTitle';

// #3044: med største skrift ble «Innboks» delt midt i ordet. Undertittelen er
// brødtekst, og den vokser helt ut.
it('tittelen slutter å vokse før et langt ord er bredere enn skjermen', async () => {
  await render(<PageTitle title="Sideturnering" subtitle="Tre runder igjen" />);
  expect(screen.getByRole('header').props.maxFontSizeMultiplier).toBe(TITLE_TEXT_CAP);
  expect(screen.getByText('Tre runder igjen').props.maxFontSizeMultiplier).toBeUndefined();

  // Målt med appens skrift: «Sideturnering» er 183 pt bred ved 28 pt, og 375-skjermen har 335 pt.
  expect(183 * TITLE_TEXT_CAP).toBeLessThanOrEqual(335);
});

it('«Rundedagboka» er lengre og større, og stopper før', async () => {
  await render(<HistoryTitle title="Rundedagboka" />);
  // 213 pt bred ved 30 pt.
  expect(213 * screen.getByRole('header').props.maxFontSizeMultiplier).toBeLessThanOrEqual(335);
});

// Skjermene med egen tittel får taket hver for seg, så en ny skjerm må ha det også.
const SRC = join(__dirname, '..');
const SCREENS = readdirSync(join(SRC, 'screens')).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'));
const TITLE = /<Text\b(?:=>|[^>])*?\b(?:(?:styles|ui)\.title|teamStyles\.heading|styles\.(?:board|team)Heading)\b(?:=>|[^>])*>/g;

const FILES = [
  ...SCREENS.map((f) => `screens/${f}`),
  'components/KickerHeader.tsx',
  'components/game/GameTicket.tsx',
  'components/signup/TeamAnswer.tsx',
  'components/signup/TeamSignupForm.tsx',
];

it.each(FILES)('titlene i %s har taket', (file) => {
  const titles = readFileSync(join(SRC, file), 'utf8').match(TITLE) ?? [];
  expect(titles.filter((t) => !t.includes('TITLE_TEXT_CAP'))).toEqual([]);
});
