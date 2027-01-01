// «Klar?» på stor skrift (Type B): verdien får sin egen linje i stedet for å
// klemmes til noen få bokstaver per linje ved siden av etiketten, og tegnet på
// «Vis avanserte innstillinger» holder seg inne i kortet.
import { render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { AdvancedToggle, Checklist } from './ReadyParts';

const VALUE = 'Trukket tilfeldig · Sist vunnet hull';
const before = Dimensions.get('window');
const showAt = async (fontScale: number) => {
  Dimensions.set({ window: { ...before, fontScale } });
  await render(<Checklist rows={[{ key: 'draw', label: 'Trekningen', value: VALUE, status: 'ok', onEdit: null }]} />);
  return {
    row: StyleSheet.flatten(screen.getByTestId('ready-row-draw').props.style),
    value: StyleSheet.flatten(screen.getByText(VALUE).props.style),
  };
};
afterEach(() => Dimensions.set({ window: before }));

it('på vanlig skrift står verdien ved siden av etiketten', async () => {
  const { row, value } = await showAt(1);
  expect(row.flexWrap).toBeUndefined();
  expect(value).toMatchObject({ flex: 1, textAlign: 'right' });
});

it('på stor skrift går verdien ned på neste linje når den ikke får plass', async () => {
  const { row, value } = await showAt(3);
  expect(row).toMatchObject({ flexWrap: 'wrap' });
  expect(value).toMatchObject({ flexGrow: 1, flexShrink: 0, maxWidth: '100%', textAlign: 'right' });
  expect(value.flex).toBeUndefined();
});

describe('«Vis avanserte innstillinger»', () => {
  const showToggle = async (fontScale: number, open: boolean) => {
    Dimensions.set({ window: { ...before, fontScale } });
    await render(<AdvancedToggle open={open} onToggle={jest.fn()} />);
    const style = (element: { props: { style?: unknown } }) => StyleSheet.flatten(element.props.style as never) as object;
    return {
      row: style(screen.getByTestId('create-advanced-toggle')),
      text: style(screen.getByText(/avanserte innstillinger$/)),
      sign: style(screen.getByText(open ? '–' : '+')),
    };
  };

  it('på vanlig skrift står tegnet ytterst på samme linje, som tegnet', async () => {
    const { row, text, sign } = await showToggle(1, true);
    expect(row).toMatchObject({ minHeight: 52, flexDirection: 'row', justifyContent: 'space-between' });
    for (const style of [row, text, sign]) {
      for (const key of ['flexWrap', 'paddingVertical', 'maxWidth', 'flexGrow', 'flexShrink', 'marginLeft']) {
        expect(style).not.toHaveProperty(key);
      }
    }
  });

  it('på stor skrift går tegnet ned på neste linje når det ikke får plass', async () => {
    const { row, text, sign } = await showToggle(3, true);
    expect(row).toMatchObject({ flexWrap: 'wrap' });
    expect(text).toMatchObject({ flexShrink: 0, maxWidth: '100%' });
    expect(sign).toMatchObject({ marginLeft: 'auto' });
  });
});
