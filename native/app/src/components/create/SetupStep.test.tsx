// #2942: plassholderen i HCP-andel-feltet viser tallet et tomt felt sender
// (Type C). Hva som lagres, er Type A i `wizardPayload.test.ts`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikken heises over importene og må bruke require */
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions, StyleSheet } from 'react-native';
import { emptyPrizeDraft } from '../../../../../lib/games/prizes';
import type { AppGameMode } from '../../lib/appFormats';
import { START_HOLE_NOTE } from '../../lib/formatSetupCopy';
import type { ModeSetup } from '../../lib/wizardPayload';
import { SetupStep, type CommonSetup, type SetupText } from './SetupStep';

jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());

const COMMON: CommonSetup = {
  name: '',
  requirePeerApproval: false,
  scoreVisibility: 'live',
  sideTournamentEnabled: false,
  sideLdCount: 0,
  sideLdRaised: false,
  sideCtpCount: 0,
  sideLdHoles: [],
  sideCtpHoles: [],
};

// #3199: finalene bygger på semifinalene, så stillingen kan ikke skjules.
it.each([
  ['mini_cup', false],
  ['stableford', true],
] as const)('«Når ser spillerne stillingen?» for %s: %s', async (mode, shown) => {
  await render(
    <SetupStep
      sections={['duringRound']}
      mode={mode}
      common={COMMON}
      onCommon={() => {}}
      setup={{}}
      onSetup={() => {}}
      text={{ allowance: '', krPerUnit: '' }}
      onText={() => {}}
      fee={{ entryFee: '', paymentLink: '', prizes: emptyPrizeDraft(), prizesOpen: false }}
      onFee={() => {}}
    />,
  );
  expect(screen.getByTestId('create-peer-approval')).toBeTruthy();
  expect(screen.queryByTestId('create-visibility-live') !== null).toBe(shown);
  expect(screen.queryByTestId('create-visibility-reveal') !== null).toBe(shown);
});

// #3044: ved siden av «Hull 1–6» fikk forklaringen plass til én bokstav per linje.
it.each([
  ['vanlig', 1, 'row'],
  ['1,2', 1.2, 'row'],
  ['stor', 1.3, 'column'],
  ['største', 3.1, 'column'],
] as const)('Patsome med %s skrift: forklaringen har plass', async (_name, fontScale, flexDirection) => {
  const before = Dimensions.get('window');
  try {
    Dimensions.set({ window: { ...before, fontScale } });
    await render(
      <SetupStep
        sections={['format']}
        mode="patsome"
        common={COMMON}
        onCommon={() => {}}
        setup={{}}
        onSetup={() => {}}
        text={{ allowance: '', krPerUnit: '' }}
        onText={() => {}}
        fee={{ entryFee: '', paymentLink: '', prizes: emptyPrizeDraft(), prizesOpen: false }}
        onFee={() => {}}
      />,
    );
    expect(StyleSheet.flatten(screen.getByTestId('create-patsome-Hull 1–6').props.style).flexDirection).toBe(flexDirection);
  } finally {
    Dimensions.set({ window: before });
  }
});

// #3174: når setningen vises, er Type A i `lib/games/startHoleNote.test.ts`.
it.each([
  ['skins', 'first_tee', true],
  ['wolf', 'first_tee', true],
  ['wolf', 'shotgun', false],
  ['nassau', 'first_tee', false],
] as const)('«Start på hull 1» for %s med %s: %s', async (mode, startType, shown) => {
  await render(
    <SetupStep
      sections={['format']}
      mode={mode}
      startType={startType}
      common={COMMON}
      onCommon={() => {}}
      setup={{}}
      onSetup={() => {}}
      text={{ allowance: '', krPerUnit: '' }}
      onText={() => {}}
      fee={{ entryFee: '', paymentLink: '', prizes: emptyPrizeDraft(), prizesOpen: false }}
      onFee={() => {}}
    />,
  );
  expect(screen.queryByText(START_HOLE_NOTE) !== null).toBe(shown);
});

async function renderStep(mode: AppGameMode, setup: ModeSetup = {}) {
  await render(
    <SetupStep
      sections={['format', 'handicap']}
      mode={mode}
      common={COMMON}
      onCommon={() => {}}
      setup={setup}
      onSetup={() => {}}
      text={{ allowance: '', krPerUnit: '' }}
      onText={() => {}}
      fee={{ entryFee: '', paymentLink: '', prizes: emptyPrizeDraft(), prizesOpen: false }}
      onFee={() => {}}
    />,
  );
  return screen.getByTestId('create-allowance').props.placeholder;
}

describe('SetupStep — plassholderen for HCP-andelen (#2942)', () => {
  it('best ball viser 85', async () => {
    expect(await renderStep('best_ball')).toBe('85');
  });

  it.each(['stableford', 'modified_stableford'] as const)('%s i par viser 85', async (mode) => {
    expect(await renderStep(mode, { stablefordTeamSize: 2 })).toBe('85');
  });

  it.each(['stableford', 'singles_matchplay', 'solo_strokeplay'] as const)('%s alene viser 100', async (mode) => {
    expect(await renderStep(mode)).toBe('100');
  });
});

// #3002: the scramble field as the web (Netto/Brutto, then «Standard» or
// «Egen prosent» under Netto) and patsome's share on holes 1–6. What is sent is Type A in wizardPayload.test.ts.
describe('SetupStep — lag-handicap og patsome-andel (#3002)', () => {
  async function renderSetup(
    mode: AppGameMode,
    setup: ModeSetup = {},
    allowance = '',
    handlers: { onSetup?: (patch: Partial<ModeSetup>) => void; onText?: (patch: { allowance?: string }) => void } = {},
  ) {
    await render(
      <SetupStep
        sections={['format', 'handicap']}
        mode={mode}
        common={COMMON}
        onCommon={() => {}}
        setup={setup}
        onSetup={handlers.onSetup ?? (() => {})}
        text={{ allowance, krPerUnit: '' }}
        onText={handlers.onText ?? (() => {})}
        fee={{ entryFee: '', paymentLink: '', prizes: emptyPrizeDraft(), prizesOpen: false }}
        onFee={() => {}}
      />,
    );
  }

  it('Texas starter på Netto og Standard: tabellen for fire, ingen tallfelt', async () => {
    await renderSetup('texas_scramble');
    expect(screen.getByTestId('create-team-hcp-netto').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-team-hcp-ngf').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-team-hcp-ngf-helper')).toHaveTextContent(/25, 20, 15 og 10/);
    expect(screen.queryByTestId('create-team-hcp')).toBeNull();
  });

  it('«Egen prosent» er ett trykk og viser tallfeltet', async () => {
    const onSetup = jest.fn();
    await renderSetup('texas_scramble', {}, '', { onSetup });
    fireEvent.press(screen.getByTestId('create-team-hcp-pct'));
    expect(onSetup).toHaveBeenLastCalledWith({ teamHandicapRule: 'pct' });
  });

  it('Florida på tre viser trelagsraden', async () => {
    await renderSetup('florida_scramble', { teamSize: 3 });
    expect(screen.getByTestId('create-team-hcp-ngf-helper')).toHaveTextContent(/30, 20 og 10/);
  });

  // The owner 27.11.2026, «B: formelen»: in Ambrose «Standard» is the formula.
  it('Ambrose starter på Standard, som er formelen, uten tallfelt', async () => {
    await renderSetup('ambrose');
    expect(screen.getByTestId('create-team-hcp-ngf').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-team-hcp-ngf-helper')).toHaveTextContent(/halve snittet/);
    expect(screen.queryByTestId('create-team-hcp')).toBeNull();
  });

  it('Brutto skriver regelen pct og prosenten 0', async () => {
    const onSetup = jest.fn();
    const onText = jest.fn();
    await renderSetup('texas_scramble', {}, '', { onSetup, onText });
    fireEvent.press(screen.getByTestId('create-team-hcp-brutto'));
    expect(onSetup).toHaveBeenLastCalledWith({ teamHandicapRule: 'pct' });
    expect(onText).toHaveBeenLastCalledWith({ allowance: '0' });
  });

  it('Netto fra brutto går tilbake til formatets start og tømmer feltet', async () => {
    const onSetup = jest.fn();
    const onText = jest.fn();
    await renderSetup('texas_scramble', { teamHandicapRule: 'pct' }, '0', { onSetup, onText });
    expect(screen.getByTestId('create-team-hcp-brutto').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByTestId('create-team-hcp-ngf')).toBeNull();
    fireEvent.press(screen.getByTestId('create-team-hcp-netto'));
    expect(onSetup).toHaveBeenLastCalledWith({ teamHandicapRule: undefined });
    expect(onText).toHaveBeenLastCalledWith({ allowance: '' });
  });

  it('patsome viser andelen på hull 1–6 under Netto, og skjuler den i Brutto', async () => {
    await renderSetup('patsome');
    expect(screen.getByTestId('create-patsome-fourball-allowance').props.placeholder).toBe('85');
    await renderSetup('patsome', { patsomeScoring: 'gross' });
    expect(screen.queryByTestId('create-patsome-fourball-allowance')).toBeNull();
  });
});

// #3002: the app does what the web field does (TeamHandicapField). The harness
// holds `setup` and `text` as CreateGame does, so a tap reaches the screen.
describe('SetupStep — lag-handicapet som på nettet (#3002)', () => {
  function Harness() {
    const [setup, setSetup] = useState<ModeSetup>({});
    const [text, setText] = useState<SetupText>({ allowance: '', krPerUnit: '' });
    return (
      <SetupStep
        sections={['format', 'handicap']}
        mode="texas_scramble"
        common={COMMON}
        onCommon={() => {}}
        setup={setup}
        onSetup={(patch) => setSetup((prev) => ({ ...prev, ...patch }))}
        text={text}
        onText={(patch) => setText((prev) => ({ ...prev, ...patch }))}
        fee={{ entryFee: '', paymentLink: '', prizes: emptyPrizeDraft(), prizesOpen: false }}
        onFee={() => {}}
      />
    );
  }
  const selected = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.selected;

  it('Netto etter Brutto henter tilbake «Egen prosent» og andelen arrangøren hadde', async () => {
    await render(<Harness />);
    await fireEvent.press(screen.getByTestId('create-team-hcp-pct'));
    await fireEvent.changeText(screen.getByTestId('create-team-hcp'), '60');
    await fireEvent.press(screen.getByTestId('create-team-hcp-brutto'));
    expect(selected('create-team-hcp-brutto')).toBe(true);
    await fireEvent.press(screen.getByTestId('create-team-hcp-netto'));
    expect(selected('create-team-hcp-pct')).toBe(true);
    expect(screen.getByTestId('create-team-hcp').props.value).toBe('60');
  });

  it('Netto etter Brutto fra Standard går tilbake til Standard', async () => {
    await render(<Harness />);
    await fireEvent.press(screen.getByTestId('create-team-hcp-brutto'));
    await fireEvent.press(screen.getByTestId('create-team-hcp-netto'));
    expect(selected('create-team-hcp-ngf')).toBe(true);
  });

  it('å skrive 0 under «Egen prosent» bytter aldri til Brutto', async () => {
    await render(<Harness />);
    await fireEvent.press(screen.getByTestId('create-team-hcp-pct'));
    await fireEvent.changeText(screen.getByTestId('create-team-hcp'), '60');
    await fireEvent.changeText(screen.getByTestId('create-team-hcp'), '0');
    expect(selected('create-team-hcp-netto')).toBe(true);
    expect(screen.getByTestId('create-team-hcp').props.value).toBe('60');
    await fireEvent.changeText(screen.getByTestId('create-team-hcp'), '00');
    expect(selected('create-team-hcp-netto')).toBe(true);
    expect(screen.getByTestId('create-team-hcp').props.value).toBe('60');
  });
});

// #3002, «B: formelen»: Ambrose never takes NGF's weighting; «Egen prosent»
// opens the field on the formula's 50, and «Standard» puts the formula back.
describe('SetupStep — Ambrose: Standard er formelen (#3002)', () => {
  function Harness() {
    const [setup, setSetup] = useState<ModeSetup>({});
    const [text, setText] = useState<SetupText>({ allowance: '', krPerUnit: '' });
    return (
      <SetupStep
        sections={['format', 'handicap']}
        mode="ambrose"
        common={COMMON}
        onCommon={() => {}}
        setup={setup}
        onSetup={(patch) => setSetup((prev) => ({ ...prev, ...patch }))}
        text={text}
        onText={(patch) => setText((prev) => ({ ...prev, ...patch }))}
        fee={{ entryFee: '', paymentLink: '', prizes: emptyPrizeDraft(), prizesOpen: false }}
        onFee={() => {}}
      />
    );
  }
  const selected = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.selected;

  it('«Egen prosent» viser tallfeltet på 50, «Standard» tar formelen tilbake', async () => {
    await render(<Harness />);
    await fireEvent.press(screen.getByTestId('create-team-hcp-pct'));
    expect(selected('create-team-hcp-pct')).toBe(true);
    expect(screen.getByTestId('create-team-hcp').props.placeholder).toBe('50');
    await fireEvent.changeText(screen.getByTestId('create-team-hcp'), '80');
    await fireEvent.press(screen.getByTestId('create-team-hcp-ngf'));
    expect(selected('create-team-hcp-ngf')).toBe(true);
    expect(screen.queryByTestId('create-team-hcp')).toBeNull();
  });
});

// #3097 tillegg 5 (Type B): formatets valg står i ett kort med sammenfoldede linjer.
// Linja viser valgt verdi, valgkortene åpnes på stedet, bare én linje er åpen om
// gangen, og «Alene» / «Par» er like store valgt og ikke valgt.
describe('SetupStep — spillereglene som sammenfoldede linjer (#3097 tillegg 5)', () => {
  async function renderFormat(mode: AppGameMode, setup: ModeSetup = {}, playerCount: number | null = null) {
    await render(
      <SetupStep
        mode={mode}
        common={COMMON}
        onCommon={() => {}}
        setup={setup}
        onSetup={() => {}}
        text={{ allowance: '', krPerUnit: '' }}
        onText={() => {}}
        fee={{ entryFee: '', paymentLink: '', prizes: emptyPrizeDraft(), prizesOpen: false }}
        onFee={() => {}}
        playerCount={playerCount}
      />,
    );
  }
  const value = (id: string) => screen.getByTestId(`create-setup-value-${id}`);

  it('Nassau: «Scoring» viser valgt verdi, og et trykk åpner kortene', async () => {
    await renderFormat('nassau', { nassauScoring: 'gross' });
    expect(screen.getByText('Nassau-oppsett')).toBeTruthy();
    expect(value('scoring')).toHaveTextContent('Brutto');
    expect(screen.queryByTestId('create-nassau-net')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-setup-line-scoring'));
    expect(screen.getByTestId('create-nassau-gross').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-nassau-net')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-setup-line-scoring'));
    expect(screen.queryByTestId('create-nassau-net')).toBeNull();
  });

  it('Shamble: hver linje viser sin verdi, og bare én linje er åpen om gangen', async () => {
    await renderFormat('shamble', { teamSize: 3, shambleVariant: 'champagne', shambleCount: 1, shambleScoring: 'gross' });
    expect(value('shamble-size')).toHaveTextContent('3-mannslag');
    expect(value('shamble-variant')).toHaveTextContent('Champagne Scramble');
    expect(value('shamble-count')).toHaveTextContent('1 laveste score');
    expect(value('shamble-scoring')).toHaveTextContent('Brutto');
    expect(screen.queryByTestId('create-shamble-size-3')).toBeNull();

    await fireEvent.press(screen.getByTestId('create-setup-line-shamble-size'));
    expect(screen.getByTestId('create-shamble-size-3')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-setup-line-shamble-variant'));
    expect(screen.getByTestId('create-shamble-variant-champagne')).toBeTruthy();
    expect(screen.queryByTestId('create-shamble-size-3')).toBeNull();
  });

  it('Texas: lagstørrelsen er en linje med verdien, og et trykk åpner kortene', async () => {
    await renderFormat('texas_scramble', { teamSize: 2 });
    expect(screen.getByText('Spilleregler')).toBeTruthy();
    expect(value('team-size')).toHaveTextContent('Par');
    expect(screen.queryByTestId('create-team-size-4')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-setup-line-team-size'));
    expect(screen.getByTestId('create-team-size-2').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-team-size-4')).toBeTruthy();
  });

  it('stableford: «Alene» og «Par» er like store valgt og ikke valgt', async () => {
    const fontSizeOf = (testID: string) =>
      StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(/./).props.style).fontSize;
    const heightOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).minHeight;
    const radio = (testID: string) => screen.getByTestId(testID).props.accessibilityState;
    await renderFormat('stableford');
    expect(radio('create-team-size-1')).toMatchObject({ selected: true });
    expect(fontSizeOf('create-team-size-1')).toBeGreaterThan(0);
    expect(fontSizeOf('create-team-size-1')).toBe(fontSizeOf('create-team-size-2'));
    expect(heightOf('create-team-size-1')).toBe(heightOf('create-team-size-2'));

    await renderFormat('stableford', { stablefordTeamSize: 2 });
    expect(radio('create-team-size-2')).toMatchObject({ selected: true });
    expect(fontSizeOf('create-team-size-1')).toBe(fontSizeOf('create-team-size-2'));
    expect(heightOf('create-team-size-1')).toBe(heightOf('create-team-size-2'));
  });

  it('et format uten egne valg har ikke noe kort', async () => {
    await renderFormat('best_ball');
    expect(screen.queryByTestId('create-setup-format-card')).toBeNull();
  });
});

// #3198: over ni hull teller bare hullkonkurransene, så «på» uten en av dem lagres som av.
describe('SetupStep — sideturneringen over ni hull (#3198)', () => {
  async function renderSide(over: Partial<CommonSetup>, holeRange = { from: 10, to: 18 }) {
    const onCommon = jest.fn();
    const view = await render(side(over, holeRange, onCommon));
    return { onCommon, show: (next: Partial<CommonSetup>) => view.rerender(side(next, holeRange, onCommon)) };
  }
  const side = (over: Partial<CommonSetup>, holeRange: { from: number; to: number }, onCommon: () => void) => (
    <SetupStep
      sections={['side']}
      mode="singles_matchplay"
      common={{ ...COMMON, ...over }}
      onCommon={onCommon}
      setup={{}}
      onSetup={() => {}}
      text={{ allowance: '', krPerUnit: '' }}
      onText={() => {}}
      fee={{ entryFee: '', paymentLink: '', prizes: emptyPrizeDraft(), prizesOpen: false }}
      onFee={() => {}}
      holeRange={holeRange}
    />
  );
  const switchOn = () => fireEvent.press(screen.getByTestId('create-side-toggle'));

  it('slått på står lengste drive på 1', async () => {
    const { onCommon } = await renderSide({});
    await switchOn();
    expect(onCommon).toHaveBeenCalledWith({ sideTournamentEnabled: true, sideLdCount: 1, sideLdRaised: true });
  });

  it('et hull til lengste drive gjør antallet til arrangørens eget', async () => {
    const { onCommon } = await renderSide({ sideTournamentEnabled: true, sideLdCount: 1, sideLdRaised: true });
    await fireEvent.press(screen.getByTestId('create-side-ld-hole-1'));
    await fireEvent.press(screen.getByTestId('create-side-ld-hole-1-pick-14'));
    expect(onCommon).toHaveBeenCalledWith({ sideLdHoles: [14], sideLdRaised: false });
  });

  it('over 18 hull røres ikke antallet', async () => {
    const { onCommon } = await renderSide({}, { from: 1, to: 18 });
    await switchOn();
    expect(onCommon).toHaveBeenCalledWith({ sideTournamentEnabled: true, sideLdCount: 0, sideLdRaised: false });
  });

  it('på med 0 og 0: linja sier at det ikke blir noen sideturnering', async () => {
    await renderSide({ sideTournamentEnabled: true });
    expect(screen.getByTestId('create-side-needs-contest')).toBeOnTheScreen();
  });

  // iPhone leser ikke `accessibilityLiveRegion`, så linja må leses opp av appen.
  it('linja leses opp på iPhone når den dukker opp, ikke når den alt står der', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const { show } = await renderSide({ sideTournamentEnabled: true });
    expect(announce).not.toHaveBeenCalled();
    await show({ sideTournamentEnabled: true, sideLdCount: 1 });
    await show({ sideTournamentEnabled: true });
    expect(announce.mock.calls).toEqual([['Velg minst én av dem. Ellers blir det ingen sideturnering.']]);
    announce.mockRestore();
  });

  it('med en hullkonkurranse, eller over 18 hull, står linja ikke der', async () => {
    await renderSide({ sideTournamentEnabled: true, sideCtpCount: 1 });
    expect(screen.queryByTestId('create-side-needs-contest')).toBeNull();
    await renderSide({ sideTournamentEnabled: true }, { from: 1, to: 18 });
    expect(screen.queryByTestId('create-side-needs-contest')).toBeNull();
  });
});
