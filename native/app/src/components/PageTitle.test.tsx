import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react-native';
import { TITLE_TEXT_CAP } from '../theme';
import { PageTitle } from './PageTitle';

// #3044: med største skrift ble «Innboks» delt midt i ordet. Undertittelen er
// brødtekst, og den vokser helt ut.
it('tittelen slutter å vokse før et langt ord er bredere enn skjermen', async () => {
  await render(<PageTitle title="Sideturnering" subtitle="Tre runder igjen" />);
  expect(screen.getByRole('header').props.maxFontSizeMultiplier).toBe(TITLE_TEXT_CAP);
  expect(screen.getByText('Tre runder igjen').props.maxFontSizeMultiplier).toBeUndefined();

  // Målt på iPhone: «Sideturnering» er 175 pt bred ved 28 pt, og 375-skjermen har 335 pt.
  expect(175 * TITLE_TEXT_CAP).toBeLessThanOrEqual(335);
});

// Skjermene med egen tittel får taket hver for seg, så en ny skjerm må ha det også.
const SRC = join(__dirname, '..');
const SCREENS = readdirSync(join(SRC, 'screens')).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'));
const TITLE = /<Text\b(?:=>|[^>])*?\b(?:(?:styles|ui)\.title|styles\.(?:board|team)Heading)\b(?:=>|[^>])*>/g;

it.each([...SCREENS.map((f) => `screens/${f}`), 'components/KickerHeader.tsx'])('titlene i %s har taket', (file) => {
  const titles = readFileSync(join(SRC, file), 'utf8').match(TITLE) ?? [];
  expect(titles.filter((t) => !t.includes('TITLE_TEXT_CAP'))).toEqual([]);
});
