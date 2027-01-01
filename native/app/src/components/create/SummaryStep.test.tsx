// native/app/src/components/create/SummaryStep.test.tsx
// #3097 tillegg 5, punkt 8: «Klar?» etter `Nyttspill-5-klar`, `-mangler`, `-avansert-a/b`
// og `-publiser`. Type B (rendret form): radene, den grå knappen med «Mangler: …», og de
// avanserte feltene som står bak «Vis avanserte innstillinger». Navigasjonen fra en rad til
// steget og logikken bak publiseringen er dekket i `CreateGame.test.tsx`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { publishLabel } from '../../lib/readyCopy';
import { SummaryStep } from './SummaryStep';

jest.mock('../../supabase', () => require('../../test/supabaseMock'));

const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

const base = {
  name: 'Lørdagsrunden',
  onName: jest.fn(),
  checklist: [
    { key: 'format' as const, label: 'Format', value: 'Stableford', status: 'ok' as const, onEdit: jest.fn() },
    { key: 'teeOff' as const, label: 'Tee-off', value: 'Ikke satt', status: 'warn' as const, onEdit: jest.fn() },
  ],
  settings: [{ key: 'handicap' as const, value: 'Netto, 100 %', sheet: <Text testID="advanced-field">felt</Text> }],
  publishText: 'Publiser — 3 spillere · Stableford · Byneset North',
  error: null,
  busy: false,
  onPublish: jest.fn(),
};

describe('SummaryStep', () => {
  it('rader med etikett og verdi, navnefelt og en lukket rad for de avanserte valgene', async () => {
    await render(<SummaryStep {...base} canPublish />);
    expect(screen.getByTestId('ready-row-format')).toHaveTextContent('FormatStableford');
    expect(screen.getByTestId('create-name').props.value).toBe('Lørdagsrunden');
    expect(screen.queryByTestId('advanced-field')).toBeNull();
    expect(screen.getByTestId('create-advanced-toggle').props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.getByTestId('create-advanced-toggle')).toHaveTextContent('Vis avanserte innstillinger+');
    await fireEvent.press(screen.getByTestId('create-advanced-toggle'));
    expect(screen.getByTestId('advanced-field')).toBeTruthy();
    expect(screen.getByTestId('create-advanced-toggle').props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByTestId('create-advanced-toggle')).toHaveTextContent('Skjul avanserte innstillinger–');
    await fireEvent.press(screen.getByTestId('create-advanced-toggle'));
    expect(screen.queryByTestId('advanced-field')).toBeNull();
  });

  it('Publiser sier hva som publiseres; grå knapp og «Mangler: …» når noe mangler', async () => {
    const { rerender } = await render(<SummaryStep {...base} canPublish />);
    expect(screen.getByTestId('create-publish')).toHaveTextContent('Publiser — 3 spillere · Stableford · Byneset North');
    const onPrimary = flat('create-publish').backgroundColor;
    expect(screen.queryByTestId('create-publish-missing')).toBeNull();

    await rerender(<SummaryStep {...base} canPublish={false} missingLine="Mangler: tee-off-tid" />);
    expect(screen.getByTestId('create-publish').props.accessibilityState).toMatchObject({ disabled: true });
    // Grå knapp: en annen bunnfarge enn hovedknappen, ikke bare lavere dekning.
    expect(flat('create-publish').backgroundColor).not.toBe(onPrimary);
    expect(flat('create-publish').opacity).toBeUndefined();
    expect(screen.getByTestId('create-publish-missing')).toHaveTextContent('Mangler: tee-off-tid');
  });
});

// #2450: «Minn gjengen på runden» etter `Nyttspill-forslag-paminnelse` (rad 61).
describe('SummaryStep — «Minn gjengen på runden»', () => {
  const preview = {
    stamp: 'fre. kl. 20:00',
    title: 'I morgen: Lørdagsrunden',
    detail: '09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Marte, Jonas og Anders.',
  };

  it('tidspunktet går ned på neste linje når det ikke får plass ved siden av avsenderen', async () => {
    await render(
      <SummaryStep {...base} canPublish eveningReminder={{ value: true, onChange: jest.fn(), preview }} />,
    );
    expect(screen.getByTestId('create-evening-reminder-head')).toHaveStyle({ flexDirection: 'row', flexWrap: 'wrap' });
  });

  it('på fra start: bryteren, kvelden og varselet slik spillerne får det', async () => {
    await render(
      <SummaryStep {...base} canPublish eveningReminder={{ value: true, onChange: jest.fn(), preview }} />,
    );
    expect(screen.getByTestId('create-evening-reminder').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByText('Påminnelse')).toBeTruthy();
    expect(screen.getByText('Minn gjengen på runden')).toBeTruthy();
    expect(screen.getByText('Kvelden før, kl. 20:00')).toBeTruthy();
    expect(screen.getByText('Slik ser den ut')).toBeTruthy();
    expect(screen.getByTestId('create-evening-reminder-preview')).toHaveTextContent(
      'TTørnyfre. kl. 20:00I morgen: Lørdagsrunden09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Marte, Jonas og Anders.',
    );
  });

  it('av: bryteren står av, og forhåndsvisningen er borte', async () => {
    const onChange = jest.fn();
    await render(<SummaryStep {...base} canPublish eveningReminder={{ value: false, onChange, preview }} />);
    expect(screen.getByTestId('create-evening-reminder').props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.queryByTestId('create-evening-reminder-preview')).toBeNull();
  });

  it('«Nå» (ingen kontroll fra skjermen): bryteren står ikke her', async () => {
    await render(<SummaryStep {...base} canPublish />);
    expect(screen.queryByTestId('create-evening-reminder')).toBeNull();
    expect(screen.queryByText('Påminnelse')).toBeNull();
  });
});

describe('publishLabel', () => {
  it('tar med det som finnes', () => {
    expect(publishLabel({ playerCount: 4, format: 'Best ball', course: 'Byneset North' })).toBe(
      'Publiser — 4 spillere · Best ball · Byneset North',
    );
    expect(publishLabel({ playerCount: 1, format: 'Solo', course: null })).toBe('Publiser — 1 spiller · Solo');
    expect(publishLabel({ playerCount: 0, format: 'Texas', course: 'Losby' })).toBe('Publiser — Texas · Losby');
  });
});
