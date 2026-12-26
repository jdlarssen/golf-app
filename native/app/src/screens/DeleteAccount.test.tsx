// native/app/src/screens/DeleteAccount.test.tsx
// Native #1876: den ene render-testen (Type C) for bekreftelsesskjermen.
//
// Setningene i seg selv er dekket av `lib/accountCopy.test.ts` (paritet mot
// webbens `messages/no.json`), og rekkefølgen POST → wipe → signOut — inkludert
// at 401 ALDRI wiper — er dekket av `data/account.test.ts`. Ingen av delene
// gjentas her; testene under leser copyen gjennom de samme funksjonene skjermen
// bruker, i stedet for å skrive av strengene.
//
// Det som blir igjen er koblingene bare en render kan bekrefte:
//
//  1. **Blokkert = ingen knapp.** Ikke en grå knapp, ikke en knapp som avvises
//     ved trykk — den skal ikke finnes i treet. Samme oppførsel som webbens
//     `/profile/slett-konto`, og hele poenget med at statusen hentes først.
//  2. **Uten svar på statusen er det også ingen knapp.** Uten nett vet vi ikke
//     om kontoen kan slettes, og da tilbys ingen sletting.
//  3. **Ikke blokkert = de tre blokkene og navnet ditt** før den røde knappen.
//  4. **Suksess navigerer ikke** — utloggingen bytter ut hele stacken, og
//     skjermen skal ikke tilby et nytt forsøk i mellomtiden.
//  5. **Et avslag navngir årsaken**, med den setningen koden hører til.
//
// #2216: en sperre du løser på nettsiden har en knapp dit i banneret
// (`deleteBlockWebLink`). Testen henter etikett og sti fra funksjonen, så
// den låser koblingen, ikke ordlyden.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { deleteAccount, fetchDeleteStatus } from '../data/account';
import { unsentAfterDrain } from '../data/logout';
import { isDeviceOnline } from '../data/syncTriggers';
import {
  ACCOUNT_TEXT,
  deleteBlockWebLink,
  describeDeleteBlock,
  describeDeleteFailure,
  type DeleteBlockReason,
} from '../lib/accountCopy';
import { openWeb } from '../lib/webLink';
import type { ScreenProps } from '../navigation';
import { queryStub, routeFrom } from '../test/supabaseMock';
import { fireForeground } from '../test/syncTriggersMock';
import { DeleteAccount } from './DeleteAccount';
import { setBottomInset, bottomPadding } from '../test/safeAreaMock';

// `mock`-prefiks kreves av jest-fabrikkene som heises over deklarasjonene.
const mockMe = 'user-me';
const mockEmail = 'spiller@example.com';
const MY_NAME = 'Jørgen Larssen';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../session', () => ({
  useSession: () => ({ userId: mockMe, email: mockEmail }),
}));
jest.mock('../data/account', () => ({
  fetchDeleteStatus: jest.fn(),
  deleteAccount: jest.fn(),
}));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('../data/logout', () => ({ unsentAfterDrain: jest.fn() }));
// Bare `openWeb` byttes ut, så knappen ikke prøver å åpne en nettleser.
jest.mock('../lib/webLink', () => ({
  ...jest.requireActual('../lib/webLink'),
  openWeb: jest.fn(),
}));

const goBack = jest.fn();
const isFocused = jest.fn(() => true);

async function renderScreen() {
  await render(
    <DeleteAccount
      {...({ navigation: { goBack, isFocused } } as unknown as ScreenProps<'DeleteAccount'>)}
    />,
  );
  await waitFor(() => {
    expect(screen.getByTestId('delete-account-screen')).toBeTruthy();
  });
}

describe('DeleteAccount', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Navneoppslaget rigges for hver test: `routeFrom` bruker opp stubbene sine.
    routeFrom({ users: [queryStub({ data: { name: MY_NAME }, error: null })] });
    (fetchDeleteStatus as jest.Mock).mockResolvedValue({ ok: true, blocked: null });
    (deleteAccount as jest.Mock).mockResolvedValue({ ok: true, mode: 'anonymized' });
    (unsentAfterDrain as jest.Mock).mockResolvedValue(0);
    (openWeb as jest.Mock).mockResolvedValue({ ok: true });
  });

  // #1954 D3: med tre knapper på Android ligger navigasjonslinja over bunnen av
  // skjermen. Innholdet skal ende over den, med samme luft som før.
  it('legger systemlinja til bunnluften', async () => {
    setBottomInset(48);
    try {
      await renderScreen();
      await screen.findByTestId('delete-account-submit');
      expect(bottomPadding('delete-account-screen')).toBe(20 + 48);
    } finally {
      setBottomInset(0);
    }
  });

  // Kontrollrunden på #2624: den blokkerte varianten har sin egen rullevisning.
  it('blokkert konto: luften under står også over systemlinja', async () => {
    (fetchDeleteStatus as jest.Mock).mockResolvedValue({ ok: true, blocked: 'admin_account' });
    setBottomInset(48);
    try {
      await renderScreen();
      await screen.findByTestId('delete-account-banner');
      expect(bottomPadding('delete-account-screen')).toBe(20 + 48);
    } finally {
      setBottomInset(0);
    }
  });

  it.each<DeleteBlockReason>(['admin_account', 'active_engagements', 'sole_club_owner'])(
    'viser banneret og ingen slette-knapp når kontoen er blokkert (%s)',
    async (blocked) => {
      (fetchDeleteStatus as jest.Mock).mockResolvedValue({ ok: true, blocked });
      await renderScreen();

      expect(screen.getByTestId('delete-account-banner')).toHaveTextContent(
        describeDeleteBlock(blocked),
      );
      // Ingen knapp i det hele tatt — ikke en grå én.
      expect(screen.queryByTestId('delete-account-submit')).toBeNull();
      expect(screen.getByTestId('delete-account-back')).toBeTruthy();

      // #2216: veien videre, der banneret sier at du løser det på nettsiden.
      const link = deleteBlockWebLink(blocked);
      if (link) {
        const button = screen.getByTestId('delete-account-web-link');
        expect(button).toHaveTextContent(link.label);
        await fireEvent.press(button);
        expect(openWeb).toHaveBeenCalledWith(link.path);
      } else {
        expect(screen.queryByTestId('delete-account-web-link')).toBeNull();
      }
    },
  );

  // «Fikk ikke spurt» er ikke det samme som «nei». Kontrakten sier les-og-vis
  // fritt: teksten skal stå der, knappen skal ikke.
  it('lar deg lese hva sletting gjør selv om statusen ikke kunne hentes', async () => {
    (fetchDeleteStatus as jest.Mock).mockResolvedValue({
      ok: false,
      reason: 'offline',
    });
    await renderScreen();

    expect(screen.getByTestId('delete-account-deleted')).toBeTruthy();
    expect(screen.getByTestId('delete-account-kept')).toBeTruthy();
    expect(screen.getByTestId('delete-account-unreachable')).toHaveTextContent(
      describeDeleteFailure('offline'),
    );
    // Ingen knapp i det hele tatt — ikke en grå én.
    expect(screen.queryByTestId('delete-account-submit')).toBeNull();
    // Og ikke forvekslet med et avslag fra serveren.
    expect(screen.queryByTestId('delete-account-banner')).toBeNull();
  });

  it('«Prøv igjen» spør på nytt, og knappen kommer når svaret er der', async () => {
    (fetchDeleteStatus as jest.Mock)
      .mockResolvedValueOnce({ ok: false, reason: 'offline' })
      .mockResolvedValueOnce({ ok: true, blocked: null });
    await renderScreen();

    await fireEvent.press(screen.getByTestId('delete-account-retry'));

    expect(await screen.findByTestId('delete-account-submit')).toBeTruthy();
    expect(screen.queryByTestId('delete-account-unreachable')).toBeNull();
    expect(fetchDeleteStatus).toHaveBeenCalledTimes(2);
  });

  it('viser hva som slettes, hva som beholdes og navnet ditt', async () => {
    await renderScreen();

    for (const line of ACCOUNT_TEXT.deletedBullets) {
      expect(screen.getByText(line)).toBeTruthy();
    }
    expect(screen.getByText(ACCOUNT_TEXT.keptBullet)).toBeTruthy();
    // Navnet kommer fra egen users-rad; e-posten er bare fallbacken.
    await waitFor(() => {
      expect(screen.getByTestId('delete-account-name')).toHaveTextContent(MY_NAME);
    });
    expect(screen.getByTestId('delete-account-submit')).toBeTruthy();
  });

  it('faller tilbake på e-posten når navnet ikke lot seg hente', async () => {
    routeFrom({
      users: [queryStub({ data: null, error: { message: 'nope', code: '42501' } })],
    });
    await renderScreen();

    // Et feilet navneoppslag skal ikke stenge skjermen — bare gjøre setningen
    // litt mindre personlig.
    expect(screen.getByTestId('delete-account-name')).toHaveTextContent(mockEmail);
    expect(screen.getByTestId('delete-account-submit')).toBeTruthy();
  });

  it('sletter og overlater resten til utloggingen', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByTestId('delete-account-submit'));

    await waitFor(() => {
      expect(deleteAccount).toHaveBeenCalledTimes(1);
    });
    // Ingen navigasjon og ingen feil: sesjonen forsvinner og `App.tsx` bytter
    // til Login. Knappen blir stående i «Sletter …» til skjermen er borte —
    // et nytt forsøk mot en konto som ikke finnes ville bare gitt 401.
    expect(goBack).not.toHaveBeenCalled();
    expect(screen.queryByTestId('delete-account-notice')).toBeNull();
    expect(screen.getByTestId('delete-account-submit')).toHaveTextContent(
      ACCOUNT_TEXT.deletePending,
    );
  });

  it('slag som ikke er sendt: spør før kontoen slettes, og sletter først på ja', async () => {
    (unsentAfterDrain as jest.Mock).mockResolvedValue(6);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await renderScreen();
    const press = () => fireEvent.press(screen.getByTestId('delete-account-submit'));
    const answer = (style: string) =>
      act(async () => alert.mock.calls.at(-1)![2]!.find((button) => button.style === style)!.onPress!());

    await press();
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls[0]![1]).toBe('6 slag er ikke lagret i Tørny og blir borte hvis du sletter nå.');
    await answer('cancel');
    expect(deleteAccount).not.toHaveBeenCalled();

    await press();
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(2));
    await answer('destructive');
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledTimes(1));
  });

  it.each([0, 6])('går du tilbake mens slagene sendes (%s igjen), slettes ingenting og ingen spør', async (unsent) => {
    let answer: (left: number) => void = () => {};
    (unsentAfterDrain as jest.Mock).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await renderScreen();
    await fireEvent.press(screen.getByTestId('delete-account-submit'));
    isFocused.mockReturnValueOnce(false);
    await act(async () => answer(unsent));
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
    expect(screen.getByTestId('delete-account-submit')).toHaveTextContent(ACCOUNT_TEXT.deleteButton);
  });

  it('uten nett: sier det med en gang, uten å spørre om slagene', async () => {
    (isDeviceOnline as jest.Mock).mockReturnValueOnce(false);
    (unsentAfterDrain as jest.Mock).mockResolvedValue(6);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await renderScreen();
    await fireEvent.press(screen.getByTestId('delete-account-submit'));
    expect(screen.getByTestId('delete-account-notice')).toHaveTextContent(describeDeleteFailure('offline'));
    expect(unsentAfterDrain).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });

  describe('appen våkner', () => {
    const wake = () => act(async () => fireForeground());

    it('avslaget er ordnet på nettsiden: slette-knappen kommer, og avslaget står til svaret er her', async () => {
      (fetchDeleteStatus as jest.Mock).mockResolvedValueOnce({ ok: true, blocked: 'sole_club_owner' });
      await renderScreen();
      let answer: (status: unknown) => void = () => {};
      (fetchDeleteStatus as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      await wake();
      expect(screen.getByTestId('delete-account-banner')).toBeTruthy();
      await act(async () => answer({ ok: true, blocked: null }));
      expect(screen.getByTestId('delete-account-submit')).toBeTruthy();
      expect(screen.queryByTestId('delete-account-banner')).toBeNull();
    });

    it('uten nett: avslaget står', async () => {
      (fetchDeleteStatus as jest.Mock).mockResolvedValueOnce({ ok: true, blocked: 'sole_club_owner' });
      await renderScreen();
      (fetchDeleteStatus as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'offline' });
      await wake();
      expect(screen.getByTestId('delete-account-banner')).toHaveTextContent(describeDeleteBlock('sole_club_owner'));
    });

    it('avslaget kom på selve slettingen: setningen er borte når det er ordnet', async () => {
      (deleteAccount as jest.Mock).mockResolvedValue({ ok: false, reason: 'sole_club_owner' });
      await renderScreen();
      await fireEvent.press(screen.getByTestId('delete-account-submit'));
      expect(await screen.findByTestId('delete-account-notice')).toBeTruthy();
      await wake();
      expect(fetchDeleteStatus).toHaveBeenCalledTimes(2);
      expect(screen.queryByTestId('delete-account-notice')).toBeNull();
    });

    it('ingen avslag på skjermen, eller en sletting i gang: spør ikke på nytt', async () => {
      await renderScreen();
      await wake();
      (deleteAccount as jest.Mock).mockReturnValue(new Promise(() => {}));
      await fireEvent.press(screen.getByTestId('delete-account-submit'));
      await wake();
      expect(fetchDeleteStatus).toHaveBeenCalledTimes(1);
    });
  });

  it.each([0, null])('ingenting å sende, eller en base som ikke svarer (%s): sletter uten å spørre', async (unsent) => {
    (unsentAfterDrain as jest.Mock).mockResolvedValue(unsent);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await renderScreen();
    await fireEvent.press(screen.getByTestId('delete-account-submit'));
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledTimes(1));
    expect(alert).not.toHaveBeenCalled();
  });

  it('sier at sesjonen er utløpt når slettingen svarer 401', async () => {
    (deleteAccount as jest.Mock).mockResolvedValue({
      ok: false,
      reason: 'unauthorized',
    });
    await renderScreen();

    await fireEvent.press(screen.getByTestId('delete-account-submit'));

    await waitFor(() => {
      expect(screen.getByTestId('delete-account-notice')).toHaveTextContent(
        describeDeleteFailure('unauthorized'),
      );
    });
    // Avslaget skal la deg prøve igjen etter ny innlogging, ikke låse skjermen.
    expect(screen.getByTestId('delete-account-submit')).toHaveTextContent(
      ACCOUNT_TEXT.deleteButton,
    );
  });
});
