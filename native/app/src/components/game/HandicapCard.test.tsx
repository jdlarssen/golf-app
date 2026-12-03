// K8-2 (#3042): the two buttons of «Sjekk handicapet ditt» (type B, props).
//
// What the card says is locked in `handicapCopy`'s own tests. This one answers a
// single layout question: with the largest text on a 375 pt screen, «Ja, stemmer»
// broke into two lines and the second line stood outside the button. Jest has no
// text layout, so the test locks the props that keep each label on one line.
import { render, screen, within } from '@testing-library/react-native';
import { HandicapCard } from './HandicapCard';

it('«Ja, stemmer» og «Oppdater» står på én linje og krymper heller enn å bryte', async () => {
  await render(
    <HandicapCard
      hcp={12.4}
      updatedAt="2026-10-01T10:00:00.000Z"
      busy={false}
      onConfirm={() => {}}
      onUpdate={() => {}}
    />,
  );

  for (const [testID, text] of [
    ['hcp-card-confirm', 'Ja, stemmer'],
    ['hcp-card-update', 'Oppdater'],
  ] as const) {
    const label = within(screen.getByTestId(testID)).getByText(text);
    expect(label.props.numberOfLines).toBe(1);
    expect(label.props.adjustsFontSizeToFit).toBe(true);
  }
});
