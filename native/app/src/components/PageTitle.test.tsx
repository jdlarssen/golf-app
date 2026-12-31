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
