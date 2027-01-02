// ScoreShape (Type C): formen er den delte `scoreShape`. Her låses fargen:
// blekk uten `toned`, scoretonen på ringene i «Hull for hull» som på webben
// (#2255), og på tallet også på scorekortet (#2385, designlerretet).
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { FRAUNCES_LINE, PALETTES } from '../../theme';
import { CARD_NUMBER_TEXT_CAP } from './cardTextCap';
import { ScoreShape } from './ScoreShape';

it('uten tone i blekk; på scorekortet står tallet i tonen, og par i blekk uten form', async () => {
  const { rerender } = await render(<ScoreShape strokes={5} par={3} />);
  expect(screen.getByTestId('shape-double-square').children[0]).toHaveStyle({
    borderColor: PALETTES.light.text,
  });
  expect(screen.getByTestId('score-shape-number')).toHaveStyle({ color: PALETTES.light.text });

  await rerender(<ScoreShape strokes={5} par={4} toned tonedNumber />);
  expect(screen.getByTestId('score-shape-number')).toHaveStyle({ color: PALETTES.light.scoreOver1Fg });
  await rerender(<ScoreShape strokes={4} par={4} toned tonedNumber />);
  expect(screen.getByTestId('shape-none')).toBeTruthy();
  expect(screen.getByTestId('score-shape-number')).toHaveStyle({ color: PALETTES.light.text });
});

it.each<[string, number, string]>([
  ['birdie', 3, PALETTES.light.scoreUnderFg],
  ['bogey', 5, PALETTES.light.scoreOver1Fg],
  ['dobbel bogey', 6, PALETTES.light.scoreOver2Fg],
])('«Hull for hull»: %s får webbens tone', async (_case, strokes, color) => {
  await render(<ScoreShape strokes={strokes} par={4} toned />);
  const box = screen.getByTestId(/^shape-/);
  expect(box.children[0]).toHaveStyle({ borderColor: color });
});

// #3199: den innerste ringen bestemmer hvor høyt tallet kan bli. I 24 pt med to ringer var
// det 13,3 pt til en linje på 17,3, så tallet ble kuttet nederst. «10» fikk 14 av 16,3 i
// bredden. Regnet ut av stilene, for jest har ingen layout.
describe.each([22, 24, 28, 29, 30, 34])('i %i pt', (size) => {
  it.each<[string, number]>([
    ['dobbel sirkel', 2],
    ['sirkel', 3],
    ['par', 4],
    ['firkant', 5],
    ['dobbel firkant', 6],
  ])('%s: tallet får hele linja si, også med stor skrift', async (_shape, strokes) => {
    await render(<ScoreShape strokes={strokes} par={4} size={size} display={10} />);
    const number = screen.getByTestId('score-shape-number');
    const text = StyleSheet.flatten(number.props.style);
    const around = StyleSheet.flatten(number.parent?.props.style);
    const inside = around.height - 2 * (around.borderWidth ?? 0);
    const line = text.fontSize * FRAUNCES_LINE * CARD_NUMBER_TEXT_CAP;
    expect(inside - text.marginTop - text.marginBottom).toBeGreaterThan(line);
    // To sifre er 1,2 ganger så brede som skriften er høy.
    expect(inside - 2 * (text.marginHorizontal ?? 0)).toBeGreaterThan(1.2 * text.fontSize * CARD_NUMBER_TEXT_CAP);
  });
});
