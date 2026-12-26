// native/app/src/components/TermsGate.test.tsx
// #3019: porten for vilkårene (type C). Avgjørelsen (husket, uten nett, feil,
// tak) er type A i `data/termsGate.test.ts`. Her sjekkes det en render kan
// bekrefte: tekstene fra tegning 15, at «Jeg godtar» lagrer og slipper inn, og at
// «Nei, logg meg ut» logger ut som «Logg ut», med spørsmålet om usendte slag.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, Text, type AlertButton } from 'react-native';
import { acceptTerms } from '../data/terms';
import { rememberTermsAccepted, termsStepFor } from '../data/termsGate';
import { logOut } from '../data/logout';
import { openWeb } from '../lib/webLink';
import { TermsGate } from './TermsGate';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/terms', () => ({ acceptTerms: jest.fn() }));
jest.mock('../data/termsGate', () => ({ termsStepFor: jest.fn(), rememberTermsAccepted: jest.fn() }));
jest.mock('../data/logout', () => ({ logOut: jest.fn() }));
jest.mock('../lib/webLink', () => ({
  ...jest.requireActual('../lib/webLink'),
  openWeb: jest.fn(async () => ({ ok: true })),
}));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);

const logOutMock = logOut as jest.Mock;

async function renderGate() {
  await render(
    <TermsGate userId="user-me">
      <Text testID="app-stack">Appen</Text>
    </TermsGate>,
  );
  await waitFor(() => expect(screen.getByTestId('terms-accept')).toBeTruthy());
}

beforeEach(() => {
  jest.clearAllMocks();
  (termsStepFor as jest.Mock).mockResolvedValue(true);
  (acceptTerms as jest.Mock).mockResolvedValue({ ok: true });
  logOutMock.mockResolvedValue({ ok: true });
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('TermsGate', () => {
  it('viser vilkårene fra tegning 15, og «Les hele vilkårene» åpner siden på nettet', async () => {
    await renderGate();
    expect(screen.getByText('Før første utslag')).toBeTruthy();
    expect(
      screen.getByText(
        'Tørny har noen få regler. Ikke skriv noe støtende i navn, rundenavn eller premier, og ikke plag andre spillere.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('Bryter noen reglene, kan Tørny fjerne det de har skrevet eller slette kontoen deres.'),
    ).toBeTruthy();
    expect(screen.getByText('Nei, logg meg ut')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('terms-read-all'));
    expect(openWeb).toHaveBeenCalledWith('/legal/vilkar');
  });

  it('«Jeg godtar» lagrer ja-et og slipper inn, også etter en lagring som feilet', async () => {
    (acceptTerms as jest.Mock).mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    await renderGate();

    await fireEvent.press(screen.getByTestId('terms-accept'));
    await waitFor(() => expect(screen.getByTestId('terms-error')).toHaveTextContent('Fikk ikke lagret svaret. Prøv igjen.'));
    expect(screen.queryByTestId('app-stack')).toBeNull();

    await fireEvent.press(screen.getByTestId('terms-accept'));
    await waitFor(() => expect(screen.getByTestId('app-stack')).toBeTruthy());
    expect(acceptTerms).toHaveBeenCalledWith('user-me');
    expect(rememberTermsAccepted).toHaveBeenCalledWith('user-me');
  });

  it('porten slipper inn uten spørsmål når avgjørelsen sier det', async () => {
    (termsStepFor as jest.Mock).mockResolvedValue(false);
    await render(
      <TermsGate userId="user-me">
        <Text testID="app-stack">Appen</Text>
      </TermsGate>,
    );
    await waitFor(() => expect(screen.getByTestId('app-stack')).toBeTruthy());
  });

  it('«Nei, logg meg ut» med usendte slag spør først, og «Avbryt» låser opp knappene', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    logOutMock.mockResolvedValueOnce({ ok: false, reason: 'unsent', pending: 3 });
    await renderGate();

    await fireEvent.press(screen.getByTestId('terms-decline'));
    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    expect(alertSpy.mock.calls[0][0]).toBe('Slag som ikke er lagret');
    expect(screen.getByText('Logger ut …')).toBeTruthy();

    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    await act(async () => {
      buttons.find((b) => b.style === 'cancel')?.onPress?.();
    });
    expect(screen.getByText('Nei, logg meg ut')).toBeTruthy();
    expect(logOutMock).toHaveBeenCalledTimes(1);
  });

  it('«Logg ut likevel» logger ut og lar slagene ligge', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    logOutMock.mockResolvedValueOnce({ ok: false, reason: 'unsent', pending: 2 }).mockResolvedValueOnce({ ok: true });
    await renderGate();

    await fireEvent.press(screen.getByTestId('terms-decline'));
    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    await act(async () => {
      buttons.find((b) => b.style === 'destructive')?.onPress?.();
    });
    expect(logOutMock).toHaveBeenLastCalledWith({ keepUnsent: true });
  });

  it('en utlogging som ikke gikk, sier det, og knappene kan trykkes igjen', async () => {
    logOutMock.mockResolvedValueOnce({ ok: false, reason: 'signout-failed' });
    await renderGate();

    await fireEvent.press(screen.getByTestId('terms-decline'));
    await waitFor(() => expect(screen.getByTestId('terms-error')).toBeTruthy());
    expect(screen.getByText('Nei, logg meg ut')).toBeTruthy();
  });

  it('en utlogging som kaster, sier det, og knappene kan trykkes igjen', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    logOutMock.mockRejectedValueOnce(new Error('boom'));
    await renderGate();

    await fireEvent.press(screen.getByTestId('terms-decline'));
    await waitFor(() => expect(screen.getByTestId('terms-error')).toHaveTextContent('Fikk ikke logget deg ut. Prøv igjen.'));
    expect(screen.getByText('Nei, logg meg ut')).toBeTruthy();
  });
});
