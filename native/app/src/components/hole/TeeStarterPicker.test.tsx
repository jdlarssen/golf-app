// To makkere som bare skilles på slutten av navnet, må kunne skilles på knappene (Type B).
import { render, screen } from '@testing-library/react-native';
import { TeeStarterPicker } from './TeeStarterPicker';

it('et langt navn går over på neste linje og kuttes ikke', async () => {
  const names = ['Anne-Kristine Nordheim', 'Anne-Kristine Nordland'];
  await render(
    <TeeStarterPicker
      question="Hvem slår ut?"
      options={names.map((name, i) => ({ userId: `p${i}`, name }))}
      saveFailed={false}
      onPick={jest.fn()}
    />,
  );
  for (const name of names) {
    expect(screen.getByText(name).props.numberOfLines).toBeUndefined();
    expect(screen.getByText(name)).toHaveStyle({ textAlign: 'center' });
  }
});
