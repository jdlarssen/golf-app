// KickerHeader (Type C): toppen er designets egen rad (#2385, «Felles topp»),
// ikke iOS sin navigasjonslinje. Her låses at raden bruker det native-stack
// gir den: pila bare når det finnes en skjerm bak, og skjermens egen
// `headerRight` i høyre boks. Og raden med bare pil (Profil), med designets
// etikett der den finnes. Tavlas bånd (#2579) er også en header, så pila står
// i alle tilstander; pillen bare når den er gitt.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { themeFor } from '../theme';
import { boardHeader, kickerHeader } from './KickerHeader';

jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);

function headerElement(
  canGoBack: boolean,
  goBack: jest.Mock,
  base = kickerHeader('Mitt scorekort', 'Scorekort'),
) {
  const options = { ...base, headerRight: () => <Text>Del</Text> };
  return options.header!({
    back: canGoBack ? { title: 'Hjem', href: undefined } : undefined,
    options,
    route: { key: 'scorecard', name: 'Scorecard' },
    navigation: { goBack } as unknown as NativeStackHeaderProps['navigation'],
  });
}

it('pila går tilbake, ordet er overskriften, og høyre-knappen står i raden; uten skjerm bak er det ingen pil', async () => {
  const goBack = jest.fn();
  const { rerender } = await render(<>{headerElement(true, goBack)}</>);

  await fireEvent.press(screen.getByLabelText('Tilbake'));
  expect(goBack).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('header', { name: 'Mitt scorekort' })).toBeTruthy();
  expect(within(screen.getByTestId('kicker-top-bar-right')).getByText('Del')).toBeTruthy();

  await rerender(<>{headerElement(false, goBack)}</>);
  expect(screen.queryByTestId('header-back')).toBeNull();
});

it('hullsiden: undertekst i ordets etikett, gull-tone, og hvit rad i sollys', async () => {
  const hole = kickerHeader('Lørdagsrunden', 'Hull 7', {
    subtitle: 'Stableford · Byneset North',
    tone: 'gold',
  });
  const { rerender } = await render(<>{headerElement(true, jest.fn(), hole)}</>);
  expect(
    screen.getByRole('header', { name: 'Lørdagsrunden, Stableford · Byneset North' }),
  ).toBeTruthy();
  expect(screen.getByText('Lørdagsrunden')).toHaveStyle({ color: themeFor('light').colors.accentText });

  await rerender(<>{headerElement(true, jest.fn(), kickerHeader('', 'Hull 7', { sunlight: true }))}</>);
  expect(screen.getByTestId('kicker-top-bar')).toHaveStyle({ backgroundColor: '#FFFFFF' });
});

// #3199: slutten av navnet sier hvilken runde og ball det er.
it('`keepEnd`: et langt navn kortes på midten, ellers til slutt', async () => {
  const name = 'Helgecupen, runde 1, ball A';
  const { rerender } = await render(<>{headerElement(true, jest.fn(), kickerHeader(name, 'Hull 7', { keepEnd: true }))}</>);
  expect(screen.getByText(name).props.ellipsizeMode).toBe('middle');
  await rerender(<>{headerElement(true, jest.fn(), kickerHeader(name, 'Hull 7'))}</>);
  expect(screen.getByText(name).props.ellipsizeMode).toBe('tail');
});

it('uten ord er raden bare pila, og pila bærer designets etikett', async () => {
  await render(
    <>{headerElement(true, jest.fn(), kickerHeader('', 'Profil', { backLabel: 'Tilbake til profil' }))}</>,
  );
  expect(screen.getByLabelText('Tilbake til profil')).toBeTruthy();
  expect(screen.queryByRole('header')).toBeNull();
});

// #3101: fanens forside i bunnmenyen har ingen pil, og sveip tilbake er av.
it('`noBack`: ingen pil og ingen sveip, også med en skjerm bak', async () => {
  const tabRoot = kickerHeader('', 'Profil', { noBack: true });
  expect(tabRoot.gestureEnabled).toBe(false);
  expect(kickerHeader('', 'Profil').gestureEnabled).toBeUndefined();
  await render(<>{headerElement(true, jest.fn(), tabRoot)}</>);
  expect(screen.queryByLabelText('Tilbake')).toBeNull();
});

// Solotavla og lagtavlas to snitt (#2579 PR 2) er samme bånd for navigatoren.
it.each(['solo', 'team', 'team-live'] as const)('tavlas bånd (%s): pila går tilbake, pillen står bare når den er gitt, og prikken bare live', async (variant) => {
  const goBack = jest.fn();
  const band = (pill?: { text: string; live: boolean }) =>
    boardHeader({ pill, kicker: 'Lørdagsrunden · Byneset', title: 'Tavla', subtitle: 'Stableford · 12 spillere', variant });
  const { rerender } = await render(<>{headerElement(true, goBack, band())}</>);

  await fireEvent.press(screen.getByLabelText('Tilbake'));
  expect(goBack).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('board-top-bar')).toHaveStyle({
    backgroundColor: themeFor('light').colors.surfaceStrong,
  });
  expect(screen.queryByTestId('board-pill')).toBeNull();

  await rerender(<>{headerElement(true, goBack, band({ text: 'Live · etter 7 hull', live: true }))}</>);
  expect(screen.getByTestId('board-pill')).toBeTruthy();
  expect(screen.getByTestId('board-pill-dot')).toBeTruthy();
  // #3044: med stor tekst bryter merket i stedet for å gå ut over kanten.
  expect(screen.getByTestId('board-pill')).toHaveStyle({ flexShrink: 1 });
  expect(screen.getByText('Live · etter 7 hull')).toHaveStyle({ flexShrink: 1 });
  expect(StyleSheet.flatten(screen.getByTestId('board-pill').props.style).height).toBeUndefined();

  await rerender(<>{headerElement(true, goBack, band({ text: 'Sluttresultat · 18 hull', live: false }))}</>);
  expect(screen.getByTestId('board-pill')).toBeTruthy();
  expect(screen.queryByTestId('board-pill-dot')).toBeNull();
});

// #2756: et avsluttet spill har setningen i rulleflaten, så toppen er bare raden.
describe('boardHeader uten tittel', () => {
  it.each(['solo', 'team'] as const)('%s: pila og pillen, ingen overskrift', async (variant) => {
    const options = boardHeader({ pill: { text: 'Sluttresultat · 18 hull', live: false }, variant });
    await render(<>{headerElement(true, jest.fn(), options)}</>);
    expect(screen.getByTestId('board-pill')).toHaveTextContent('Sluttresultat · 18 hull');
    expect(screen.queryByRole('header')).toBeNull();
    expect(screen.getByTestId('board-top-bar')).toHaveStyle({ paddingBottom: 0 });
  });
});
