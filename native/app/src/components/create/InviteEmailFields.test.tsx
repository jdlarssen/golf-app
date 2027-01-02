// native/app/src/components/create/InviteEmailFields.test.tsx
// Type C (#3044): med stor skrift står hele adressen i lista, så to adresser på samme
// bokstav ikke ser like ut. Hvem som får plass, låses i `PlayersStep.test.tsx`.
import { render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { INVITE_EMAIL } from '../../lib/guestCopy';
import { CTA_TEXT_CAP } from '../../theme';
import { InviteEmailList } from './InviteEmailFields';

const WINDOW = Dimensions.get('window');
afterEach(() => Dimensions.set({ window: WINDOW }));

it.each([
  ['vanlig', 1, false],
  ['1,2', 1.2, false],
  ['stor', 1.3, true],
  ['største', 3.1, true],
] as const)('med %s skrift', async (_name, fontScale, stacked) => {
  Dimensions.set({ window: { ...WINDOW, fontScale } });
  await render(<InviteEmailList emails={['ola.nordmann@example.com', 'ola.hansen@example.com']} room={1} onRemove={jest.fn()} />);
  // Merket og × får plass ved siden av hverandre på den smaleste telefonen.
  expect(screen.getByText(INVITE_EMAIL.noRoom).props.maxFontSizeMultiplier).toBe(CTA_TEXT_CAP);
  for (const i of [0, 1]) {
    const email = screen.getByTestId(`create-email-${i}`);
    expect(email.props.maxFontSizeMultiplier).toBe(CTA_TEXT_CAP);
    expect(email.props.numberOfLines).toBe(stacked ? undefined : 1);
    expect(StyleSheet.flatten(email.props.style)).toMatchObject(stacked ? { flexBasis: '70%', flexShrink: 0 } : { flex: 1 });
    expect(StyleSheet.flatten(email.parent!.props.style).flexWrap).toBe(stacked ? 'wrap' : undefined);
  }
});
