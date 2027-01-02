// #3138: «Send resultatet til gjesten» på en ferdig runde. Hvem som får lista,
// er rutas regel (`app/api/games/[id]/guest-result/route.test.ts`); ordene er
// `guestResultCopy.test.ts` sine. Her låses det seksjonen gjør med svarene.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikker henter modulen med require */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import { fetchGuestResultTargets, sendGuestResult } from '../../data/guestResult';
import type { BundleGame, BundlePlayer } from '../../data/gameBundle';
import { GUEST_RESULT } from '../../lib/guestResultCopy';
import { homeBundle, homePlayer } from '../../test/homeFixtures';
import { GuestResultSection } from './GuestResultSection';

jest.mock('../../supabase', () => require('../../test/supabaseMock'));
jest.mock('../../data/guestResult', () => ({
  fetchGuestResultTargets: jest.fn(async () => [{ userId: 'gjest', name: 'Gina Gjest', sentTo: null }]),
  sendGuestResult: jest.fn(async () => ({ ok: true, sentTo: 'gina@example.com', mail: 'sent' })),
}));

const fetchMock = jest.mocked(fetchGuestResultTargets);
const sendMock = jest.mocked(sendGuestResult);

const withGuest = (): BundlePlayer[] => [
  homePlayer({ userId: 'me' }),
  homePlayer({ userId: 'gjest', name: 'Gina Gjest', isGuest: true }),
];

async function renderSection(status: BundleGame['status'] = 'finished', players = withGuest()) {
  await render(<GuestResultSection bundle={homeBundle({ game: { id: 'game-1', status }, players })} scores={[]} />);
}

beforeEach(() => jest.clearAllMocks());

describe('GuestResultSection', () => {
  it('sender adressen for gjesten og viser kvitteringen og «Sendt til …»', async () => {
    await renderSection();
    await screen.findByTestId('guest-result-gjest');
    expect(screen.getByTestId('guest-result-gjest-send')).toHaveTextContent('Send resultatet');

    await fireEvent.changeText(screen.getByTestId('guest-result-gjest-email'), 'Gina@Example.com');
    await fireEvent.press(screen.getByTestId('guest-result-gjest-send'));

    expect(sendMock).toHaveBeenCalledWith('game-1', 'gjest', 'Gina@Example.com');
    await waitFor(() =>
      expect(screen.getByTestId('guest-result-gjest-notice')).toHaveTextContent(
        'Resultatet er sendt til gina@example.com. Gjesten logger inn med den adressen og tar over kontoen.',
      ),
    );
    expect(screen.getByTestId('guest-result-gjest-sent-to')).toHaveTextContent(
      'Sendt til gina@example.com. Gjesten har ikke logget inn ennå.',
    );
    expect(screen.getByTestId('guest-result-gjest-send')).toHaveTextContent('Send på nytt');
  });

  it('en adresse med konto gir nettets tekst', async () => {
    sendMock.mockResolvedValueOnce({ ok: false, reason: 'guest_email_taken' });
    await renderSection();
    await fireEvent.changeText(await screen.findByTestId('guest-result-gjest-email'), 'kari@example.com');
    await fireEvent.press(screen.getByTestId('guest-result-gjest-send'));
    await waitFor(() =>
      expect(screen.getByTestId('guest-result-gjest-notice')).toHaveTextContent(
        'E-posten har allerede en Tørny-konto. Resultatet kan ikke flyttes dit.',
      ),
    );
    expect(screen.queryByTestId('guest-result-gjest-sent-to')).toBeNull();
  });

  it('uten nett gir det en feiltekst, ikke en krasj', async () => {
    sendMock.mockResolvedValueOnce({ ok: false, reason: 'offline' });
    await renderSection();
    await fireEvent.changeText(await screen.findByTestId('guest-result-gjest-email'), 'kari@example.com');
    await fireEvent.press(screen.getByTestId('guest-result-gjest-send'));
    await waitFor(() =>
      expect(screen.getByTestId('guest-result-gjest-notice')).toHaveTextContent(
        'Du er uten nett. Prøv igjen når nettet er tilbake.',
      ),
    );
  });

  it('et kast i sendingen gir nettets «Noe gikk galt»', async () => {
    sendMock.mockRejectedValueOnce(new Error('boom'));
    await renderSection();
    await fireEvent.press(await screen.findByTestId('guest-result-gjest-send'));
    await waitFor(() =>
      expect(screen.getByTestId('guest-result-gjest-notice')).toHaveTextContent(
        'Noe gikk galt med sendingen. Prøv igjen.',
      ),
    );
  });

  it('en gjest det alt er sendt til, viser adressen og «Send på nytt»', async () => {
    fetchMock.mockResolvedValueOnce([{ userId: 'gjest', name: 'Gina Gjest', sentTo: 'gina@example.com' }]);
    await renderSection();
    expect(await screen.findByTestId('guest-result-gjest-sent-to')).toHaveTextContent(
      'Sendt til gina@example.com. Gjesten har ikke logget inn ennå.',
    );
    expect(screen.getByTestId('guest-result-gjest-email').props.value).toBe('gina@example.com');
    expect(screen.getByTestId('guest-result-gjest-send')).toHaveTextContent('Send på nytt');
  });

  it('en feilet lesing gir ingen seksjon', async () => {
    fetchMock.mockResolvedValueOnce(null);
    await renderSection();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId('guest-result-section')).toBeNull();
  });

  it('to gjester med samme navn har laget og banehandicapet under navnet', async () => {
    fetchMock.mockResolvedValueOnce([
      { userId: 'a', name: 'Ola', sentTo: null },
      { userId: 'b', name: 'Ola', sentTo: null },
      { userId: 'gjest', name: 'Gina Gjest', sentTo: null },
    ]);
    const ola = { name: 'Ola', isGuest: true, courseHandicap: 18 };
    await renderSection('finished', [
      ...withGuest(),
      homePlayer({ userId: 'a', ...ola }),
      homePlayer({ userId: 'b', ...ola, courseHandicap: 24 }),
    ]);
    expect(await screen.findByTestId('guest-result-a-who')).toHaveTextContent('Banehandicap 18');
    expect(screen.getByTestId('guest-result-b-who')).toHaveTextContent('Banehandicap 24');
    expect(screen.queryByTestId('guest-result-gjest-who')).toBeNull();
    // «Banehandicap» er 94,3 bredt i 14 pt, og kortet har 254 på en skjerm som er 320 bred.
    expect(94.3 * screen.getByTestId('guest-result-a-who').props.maxFontSizeMultiplier).toBeLessThanOrEqual(254);
  });

  it('en runde uten gjest gjør ikke kallet', async () => {
    await renderSection('finished', [homePlayer({ userId: 'me' })]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId('guest-result-section')).toBeNull();
  });
});

describe('«Send resultatet» fra feltet', () => {
  it('lukker tastaturet, så kvitteringen under knappen synes', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    try {
      await renderSection();
      await fireEvent.press(await screen.findByTestId('guest-result-gjest-send'));
      expect(dismiss).toHaveBeenCalledTimes(1);
    } finally {
      dismiss.mockRestore();
    }
  });

  it('teksten ved siden av hjulet midtstilles ikke mens resultatet sendes (#3044)', async () => {
    let answer!: (value: Awaited<ReturnType<typeof sendGuestResult>>) => void;
    sendMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await renderSection();
    await fireEvent.press(await screen.findByTestId('guest-result-gjest-send'));
    expect(screen.getByText(GUEST_RESULT.sendPending)).toHaveStyle({ textAlign: 'auto' });
    await act(async () => answer({ ok: true, sentTo: 'gina@example.com', mail: 'sent' }));
  });

  it('to raske trykk sender resultatet én gang, og et nytt trykk etterpå sender igjen', async () => {
    await renderSection();
    const button = await screen.findByTestId('guest-result-gjest-send');
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    expect(sendMock).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('guest-result-gjest-send'));
    expect(sendMock).toHaveBeenCalledTimes(2);
  });
});
