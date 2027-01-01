// «Klar?» på stor skrift (Type B): verdien får sin egen linje i stedet for å
// klemmes til noen få bokstaver per linje ved siden av etiketten, og tegnet på
// «Vis avanserte innstillinger» holder seg inne i kortet.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikken heises over importene */
import { render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { AdvancedToggle, Checklist, SeatsAndDeadline } from './ReadyParts';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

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

// #3199: ved siden av knappene ble «Antall plasser» delt inne i ordene.
describe('«Plasser og frist»', () => {
  const showSeats = async (fontScale: number) => {
    Dimensions.set({ window: { ...before, fontScale } });
    const none = jest.fn();
    await render(
      <SeatsAndDeadline
        cap={16} canCap canAddSeat formatMax={null} flights={4} onLess={none} onMore={none}
        deadlineText={null} deadlineProblem={null} deadline={null} onDeadline={none} showsWaitlist waitlist onWaitlist={none}
      />,
    );
    const style = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);
    return { seats: style('seats-row'), seatsText: style('seats-text'), waitlist: style('waitlist-row'), waitlistText: style('waitlist-text') };
  };

  it('på vanlig skrift står knappene ved siden av teksten', async () => {
    const { seats, seatsText, waitlist, waitlistText } = await showSeats(1);
    for (const row of [seats, waitlist]) expect(row.flexWrap).toBeUndefined();
    for (const text of [seatsText, waitlistText]) expect(text).toEqual({ flex: 1, minWidth: 0, gap: 2 });
  });

  it('på stor skrift går knappene og bryteren ned på neste linje når teksten trenger plassen', async () => {
    const { seats, seatsText, waitlist, waitlistText } = await showSeats(3.1);
    for (const row of [seats, waitlist]) expect(row.flexWrap).toBe('wrap');
    expect(seatsText).toMatchObject({ flexGrow: 1, flexShrink: 0, flexBasis: '70%' });
    // Bryteren er 52 bred. Med mindre ble den stående på 375, og «Venteliste» ble delt.
    expect(waitlistText).toMatchObject({ flexGrow: 1, flexShrink: 0, flexBasis: '81%' });
  });
});
