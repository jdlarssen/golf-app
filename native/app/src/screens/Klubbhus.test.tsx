// #3101: Klubbhuset som meny (Type C). To grupper med fire rader, i Profils mønster,
// og hver rad åpner riktig skjerm. Banene har sin egen side (`Courses.test.tsx`), og
// veien tilbake står i `components/BottomNav.navigator.test.tsx`, i en ekte navigator.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { fetchOwnProfile } from '../data/profile';
import type { ScreenProps } from '../navigation';
import { SessionProvider } from '../session';
import { Klubbhus } from './Klubbhus';

jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/profile', () => ({ fetchOwnProfile: jest.fn() }));

beforeEach(() => {
  (fetchOwnProfile as jest.Mock).mockResolvedValue({
    name: 'Jørgen Larssen',
    nickname: null,
    hcpIndex: 12.4,
    handicapUpdatedAt: null,
    gender: null,
    level: null,
    isAdmin: false,
    profileCompletedAt: '2026-01-01T00:00:00Z',
    createdAt: '2026-01-01T00:00:00Z',
  });
});

async function renderKlubbhus() {
  const navigate = jest.fn();
  const props = {
    navigation: { navigate },
    route: { key: 'klubbhus', name: 'Klubbhus' },
  } as unknown as ScreenProps<'Klubbhus'>;
  await render(
    <SessionProvider value={{ userId: 'me', email: 'kari@example.test' }}>
      <Klubbhus {...props} />
    </SessionProvider>,
  );
  return { navigate };
}

it('har overskriften og to grupper: Spill med Turneringer, Klubben med Baner, Toppliste og Æreslista', async () => {
  await renderKlubbhus();
  const headers = screen.getAllByRole('header').map((node) => node.props.children as string);
  expect(headers).toEqual(['Klubbhuset', 'Spill', 'Klubben']);

  const games = within(screen.getByTestId('klubbhus-section-games'));
  expect(games.getAllByRole('button').map((node) => node.props.testID)).toEqual(['klubbhus-row-tournaments']);
  const club = within(screen.getByTestId('klubbhus-section-club'));
  expect(club.getAllByRole('button').map((node) => node.props.testID)).toEqual([
    'klubbhus-row-courses',
    'klubbhus-row-toppliste',
    'klubbhus-row-aeresliste',
  ]);
  // Ingen topp-rad og dermed ingen pil: skjermen har ingen tilbakeknapp selv.
  expect(screen.queryByLabelText('Tilbake')).toBeNull();
});

it('hver rad har en etikett og én kort understrek', async () => {
  await renderKlubbhus();
  const text = (id: string) => screen.getByTestId(id);
  expect(text('klubbhus-row-tournaments')).toHaveTextContent('TurneringerMeld deg på åpne runder');
  expect(text('klubbhus-row-courses')).toHaveTextContent('BanerFinn eller legg til en bane');
  expect(text('klubbhus-row-toppliste')).toHaveTextContent('TopplisteSeire, birdies og runder i sesongen');
  expect(text('klubbhus-row-aeresliste')).toHaveTextContent('ÆreslistaHole-in-one og albatross, alle år');
});

it('hver rad åpner riktig skjerm, og Topplista får dine initialer', async () => {
  const { navigate } = await renderKlubbhus();
  await fireEvent.press(screen.getByTestId('klubbhus-row-tournaments'));
  expect(navigate).toHaveBeenLastCalledWith('Terminliste');
  await fireEvent.press(screen.getByTestId('klubbhus-row-courses'));
  expect(navigate).toHaveBeenLastCalledWith('Courses');
  await fireEvent.press(screen.getByTestId('klubbhus-row-aeresliste'));
  expect(navigate).toHaveBeenLastCalledWith('Aeresliste', { from: 'klubbhus' });

  // Initialene kommer fra profilen, som på Profil; raden venter ikke på dem.
  await screen.findByTestId('klubbhus-row-toppliste');
  await fireEvent.press(screen.getByTestId('klubbhus-row-toppliste'));
  expect(fetchOwnProfile).toHaveBeenCalledWith('me');
  expect(navigate).toHaveBeenLastCalledWith('Toppliste', { selfInitials: 'JL' });
});

it('en profil som ikke lar seg lese, hindrer ikke Topplista', async () => {
  (fetchOwnProfile as jest.Mock).mockRejectedValue(new Error('nett'));
  const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const { navigate } = await renderKlubbhus();
  await fireEvent.press(screen.getByTestId('klubbhus-row-toppliste'));
  expect(navigate).toHaveBeenLastCalledWith('Toppliste', { selfInitials: undefined });
  spy.mockRestore();
});
