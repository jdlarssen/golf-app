// «Klar?» på stor skrift (Type B): verdien får sin egen linje i stedet for å
// klemmes til noen få bokstaver per linje ved siden av etiketten.
import { render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { Checklist } from './ReadyParts';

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
