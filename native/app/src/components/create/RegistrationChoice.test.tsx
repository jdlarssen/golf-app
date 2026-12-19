// native/app/src/components/create/RegistrationChoice.test.tsx
// Type B (#3097 tillegg 5): påmeldingen på steg 4 er én sammenfoldet linje, og
// «Individuelt / Lag» er én segmentkontroll med lik størrelse valgt og ikke valgt.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikken heises over importene og må bruke require */
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { RegistrationChoice } from './RegistrationChoice';

jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());

function view(over: Partial<Parameters<typeof RegistrationChoice>[0]> = {}) {
  return (
    <RegistrationChoice
      mode="invite_only"
      type="solo"
      letFriendsSkipGate={false}
      supportsTeams
      organiserOffRoster={false}
      onMode={jest.fn()}
      onType={jest.fn()}
      onLetFriendsSkipGate={jest.fn()}
      {...over}
    />
  );
}

const fontSizeOf = (testID: string) =>
  StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(/./).props.style).fontSize;
const minHeightOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).minHeight;

describe('påmeldingslinja', () => {
  it('viser det valgte kortet, og de tre kortene åpnes på stedet', async () => {
    const onMode = jest.fn();
    await render(view({ mode: 'open', onMode }));
    expect(screen.getByTestId('create-registration-value')).toHaveTextContent('Åpen påmelding');
    expect(screen.queryByTestId('create-registration-invite_only')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-registration-line'));
    expect(screen.getByTestId('create-registration-open').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('create-registration-invite_only'));
    expect(onMode).toHaveBeenCalledWith('invite_only');
  });

  it('bryteren står under linja og bare under godkjenning', async () => {
    const { rerender } = await render(view());
    expect(screen.queryByTestId('create-registration-friends')).toBeNull();
    await rerender(view({ mode: 'manual_approval' }));
    expect(screen.getByTestId('create-registration-friends')).toBeTruthy();
  });
});

describe('«Individuelt / Lag» er én segmentkontroll', () => {
  it('har lik skriftstørrelse og høyde valgt og ikke valgt', async () => {
    const { rerender } = await render(view({ type: 'solo' }));
    expect(screen.getByTestId('create-registration-type-solo').props.accessibilityState).toMatchObject({ selected: true });
    expect(fontSizeOf('create-registration-type-solo')).toBeGreaterThan(0);
    expect(fontSizeOf('create-registration-type-solo')).toBe(fontSizeOf('create-registration-type-team'));
    expect(minHeightOf('create-registration-type-solo')).toBe(minHeightOf('create-registration-type-team'));
    await rerender(view({ type: 'team' }));
    expect(screen.getByTestId('create-registration-type-team').props.accessibilityState).toMatchObject({ selected: true });
    expect(fontSizeOf('create-registration-type-solo')).toBe(fontSizeOf('create-registration-type-team'));
    expect(minHeightOf('create-registration-type-solo')).toBe(minHeightOf('create-registration-type-team'));
  });

  it('står uten lag-valget når formatet ikke har lag, og velger typen ved trykk', async () => {
    const onType = jest.fn();
    const { rerender } = await render(view({ supportsTeams: false }));
    expect(screen.queryByTestId('create-registration-what')).toBeNull();
    await rerender(view({ onType }));
    await fireEvent.press(screen.getByTestId('create-registration-type-team'));
    expect(onType).toHaveBeenCalledWith('team');
  });
});
