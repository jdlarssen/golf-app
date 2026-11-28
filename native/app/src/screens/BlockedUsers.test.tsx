// native/app/src/screens/BlockedUsers.test.tsx
// #3019: den ene render-testen (type C) for «Blokkerte» (tegning 12 og 13).
//  - Lista viser navn, dato og «Opphev» på hver rad.
//  - «Opphev» spør først; ja fjerner raden når opphevingen er lagret.
//  - En oppheving som ikke ble lagret (uten nett), lar raden stå med linja.
//  - Fantes blokkeringen ikke lenger, hentes lista på nytt.
//  - Tom liste: «Ingen er blokkert.»
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';
import { fetchBlocks, unblockUser } from '../data/blocks';
import type { ScreenProps } from '../navigation';
import { BlockedUsers } from './BlockedUsers';

jest.mock('../data/blocks', () => ({ fetchBlocks: jest.fn(), unblockUser: jest.fn() }));
jest.mock('../session', () => ({ useSession: () => ({ userId: 'me', email: 'meg@example.test' }) }));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);

const fetchMock = fetchBlocks as jest.Mock;
const unblockMock = unblockUser as jest.Mock;
const KRISTIAN = { userId: 'kristian', name: 'Kristian Holm', blockedAt: '2026-11-28T10:00:00Z' };
const JONAS = { userId: 'jonas', name: 'Jonas Berg', blockedAt: '2026-11-03T10:00:00Z' };

let alertSpy: jest.SpyInstance;

async function renderList() {
  await render(<BlockedUsers {...({} as ScreenProps<'BlockedUsers'>)} />);
}

async function confirmUnblock(userId: string) {
  await fireEvent.press(screen.getByTestId(`blocked-unblock-${userId}`));
  const buttons = alertSpy.mock.calls.at(-1)?.[2] as AlertButton[];
  await act(async () => {
    buttons.find((b) => b.text === 'Opphev')?.onPress?.();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock.mockResolvedValue({ ok: true, blocks: [KRISTIAN, JONAS] });
  unblockMock.mockResolvedValue({ ok: true });
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('BlockedUsers', () => {
  it('viser hvem som er blokkert, med datoen og «Opphev»', async () => {
    await renderList();
    await waitFor(() => expect(screen.getByTestId('blocked-users-list')).toBeTruthy());

    expect(screen.getByText('Kristian Holm')).toBeTruthy();
    expect(screen.getByText('Blokkert 28. november')).toBeTruthy();
    expect(screen.getByText('Jonas Berg')).toBeTruthy();
    expect(screen.getByText('Blokkert 3. november')).toBeTruthy();
    expect(screen.getAllByText('Opphev')).toHaveLength(2);
    expect(screen.getByText('Runder dere alt er med i sammen, står som før.')).toBeTruthy();
  });

  it('«Opphev» spør først, og ja fjerner raden når opphevingen er lagret', async () => {
    await renderList();
    await waitFor(() => expect(screen.getByTestId('blocked-users-list')).toBeTruthy());

    await confirmUnblock('kristian');
    expect(alertSpy.mock.calls[0][0]).toBe('Oppheve blokkeringen?');
    expect(alertSpy.mock.calls[0][1]).toBe(
      'Kristian Holm kan igjen legge deg til i runder. Dere blir ikke venner igjen av seg selv.',
    );
    expect(unblockMock).toHaveBeenCalledWith('me', 'kristian');
    await waitFor(() => expect(screen.queryByText('Kristian Holm')).toBeNull());
    expect(screen.getByText('Jonas Berg')).toBeTruthy();
  });

  it('uten nett står raden igjen, med linja', async () => {
    unblockMock.mockResolvedValue({ ok: false, reason: 'offline' });
    await renderList();
    await waitFor(() => expect(screen.getByTestId('blocked-users-list')).toBeTruthy());

    await confirmUnblock('kristian');
    await waitFor(() => expect(screen.getByTestId('blocked-users-error')).toBeTruthy());
    expect(screen.getByText('Kristian Holm')).toBeTruthy();
  });

  it('fantes blokkeringen ikke lenger, hentes lista på nytt', async () => {
    unblockMock.mockResolvedValue({ ok: false, reason: 'not_found' });
    await renderList();
    await waitFor(() => expect(screen.getByTestId('blocked-users-list')).toBeTruthy());
    fetchMock.mockResolvedValue({ ok: true, blocks: [JONAS] });

    await confirmUnblock('kristian');
    await waitFor(() => expect(screen.queryByText('Kristian Holm')).toBeNull());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('tom liste: «Ingen er blokkert.», og lista som ikke lastet, har «Prøv igjen»', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, reason: 'load_failed' }).mockResolvedValueOnce({ ok: true, blocks: [] });
    await renderList();
    await waitFor(() => expect(screen.getByTestId('blocked-users-load-error')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('blocked-users-retry'));
    await waitFor(() => expect(screen.getByText('Ingen er blokkert.')).toBeTruthy());
  });
});
