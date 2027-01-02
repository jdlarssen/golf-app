// native/app/src/components/create/TeamsStep.test.tsx
// Type B (#3097 PR 5): lagskjermen. Lagkortene følger antallet (#2148, som
// nettets `teamGridShape`), trykk spilleren så laget, bytt, «Jevne lag»/«Trekk
// tilfeldig»/«Tøm lag», sider i singles, flights og «Tid mellom flightene».
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { useState } from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import type { TeeOption } from '../../data/createGame';
import type { AppGameMode } from '../../lib/appFormats';
import { balancePlayersOf, startGroupsForDraft, teamScreenModel } from '../../lib/teamScreen';
import type { DraftPlayer, ModeSetup } from '../../lib/wizardPayload';
import { expectTouchTarget } from '../../test/touchTarget';
import { DISC_TEXT_CAP } from '../../theme';
import { TeamsStep } from './TeamsStep';

jest.mock('../../supabase', () => require('../../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());

const HCP: Record<string, number> = { a: 4.2, b: 18.1, c: 11, d: 27.5, e: 9, f: 30 };
const players = (...ids: string[]): DraftPlayer[] =>
  ids.map((userId) => ({ userId, teeGender: 'M', teamNumber: null }));

function Harness({
  mode,
  setup = {},
  start,
  onBalance = jest.fn(),
  onRandom = jest.fn(),
  tees = [],
  onTeeBox = jest.fn(),
  names: startNames = {},
}: {
  mode: AppGameMode;
  setup?: ModeSetup;
  start: DraftPlayer[];
  onBalance?: () => void;
  onRandom?: () => void;
  tees?: TeeOption[];
  onTeeBox?: (userId: string, teeBoxId: string) => void;
  names?: Record<number, string>;
}) {
  const [list, setList] = useState(start);
  const [names, setNames] = useState<Record<number, string>>(startNames);
  const [interval, setInterval] = useState<8 | 10 | 12>(10);
  const balance = balancePlayersOf(list, (id) => ({ name: `Spiller ${id}`, hcpIndex: HCP[id] ?? null, pending: false }));
  const model = teamScreenModel({ mode, setup, picks: list, balance });
  return (
    <TeamsStep
      model={model}
      players={list}
      nameOf={(id) => `Spiller ${id}`}
      hcpOf={(id) => HCP[id] ?? null}
      onPlayers={setList}
      onBalance={onBalance}
      onRandom={onRandom}
      startGroups={startGroupsForDraft({
        name: 'x',
        gameMode: mode,
        courseId: 'c',
        teeBoxId: 't',
        teeOffAt: '2026-09-01T07:00:00.000Z',
        players: list,
        setup,
        teeIntervalMinutes: interval,
      })}
      teeInterval={interval}
      onTeeInterval={setInterval}
      teeAvailability={{ M: true, D: true, J: true }}
      teeRatings={null}
      teeNote={null}
      tees={tees}
      roundTee={tees[0] ?? null}
      onTee={jest.fn()}
      onTeeBox={onTeeBox}
      teamNames={names}
      onTeamName={(team, name) => setNames((cur) => ({ ...cur, [team]: name }))}
    />
  );
}

// #3044: to kort i bredden ga navnet plass til «A.», og summen gikk ut av kortet.
describe.each([
  ['vanlig', 1, false],
  ['1,2', 1.2, false],
  ['stor', 1.3, true],
  ['største', 3.1, true],
] as const)('lagkortene med %s skrift', (_name, fontScale, stacked) => {
  const before = Dimensions.get('window');
  beforeEach(() => Dimensions.set({ window: { ...before, fontScale } }));
  afterEach(() => Dimensions.set({ window: before }));
  const styleOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);

  it(stacked ? 'ett kort i bredden, og hele navnet står' : 'to kort i bredden, og navnet på én linje', async () => {
    const start = players('a', 'b', 'c', 'd').map((p, i) => ({ ...p, teamNumber: i < 2 ? 1 : 2 }));
    await render(<Harness mode="best_ball" start={start} />);
    expect(styleOf('create-team-card-1').flexBasis).toBe(stacked ? undefined : '48%');
    const grid = StyleSheet.flatten(screen.getByTestId('create-team-card-1').parent!.props.style);
    expect(grid.flexDirection).toBe(stacked ? 'column' : 'row');
    expect(styleOf('create-team-tile-a').flexWrap).toBe(stacked ? 'wrap' : undefined);
    expect(within(screen.getByTestId('create-team-tile-a')).getByText('Spiller a').props.numberOfLines).toBe(stacked ? undefined : 1);
    expect(styleOf('create-team-hcp-1').flexWrap).toBe(stacked ? 'wrap' : undefined);
  });
});

describe('lagkortene følger antallet (#2148)', () => {
  it('best ball med 6: lag 1–3, ingen lag 4', async () => {
    await render(<Harness mode="best_ball" start={players('a', 'b', 'c', 'd', 'e', 'f')} />);
    expect(screen.getByTestId('create-team-card-3')).toBeTruthy();
    expect(screen.queryByTestId('create-team-card-4')).toBeNull();
  });

  it('best ball med 40: 20 lag, aldri flere', async () => {
    const ids = Array.from({ length: 40 }, (_, i) => `x${i + 1}`);
    await render(<Harness mode="best_ball" start={players(...ids)} />);
    expect(screen.getByTestId('create-team-card-20')).toBeTruthy();
    expect(screen.queryByTestId('create-team-card-21')).toBeNull();
  });
});

// #3199: setningen følger `allowedTeamSizes`, som også tar et lag med én mindre.
describe('setningen over lagene sier hvilke lag som er lov', () => {
  it.each<[AppGameMode, ModeSetup, string]>([
    ['texas_scramble', { teamSize: 4 }, 'Inntil 10 lag à 4 spillere. Minst ett lag må ha 4, resten kan ha 3. Tomme lag publiseres ikke.'],
    ['florida_scramble', { teamSize: 3 }, 'Inntil 13 lag à 3 spillere. Hvert lag må ha enten 0 eller 3 spillere. Tomme lag publiseres ikke.'],
  ])('%s %j', async (mode, setup, text) => {
    await render(<Harness mode={mode} setup={setup} start={players('a', 'b', 'c', 'd')} />);
    expect(screen.getByText(text)).toBeTruthy();
  });
});

describe('trykk spilleren, så laget', () => {
  it('flytt, et fullt lag tar ikke flere, og bytt', async () => {
    await render(<Harness mode="best_ball" start={players('a', 'b', 'c', 'd')} />);
    await fireEvent.press(screen.getByTestId('create-team-tile-a'));
    expect(screen.getByTestId('create-team-strip')).toHaveTextContent(/Spiller a er valgt/);
    await fireEvent.press(screen.getByTestId('create-team-move-1'));
    await fireEvent.press(screen.getByTestId('create-team-tile-b'));
    await fireEvent.press(screen.getByTestId('create-team-move-1'));
    await fireEvent.press(screen.getByTestId('create-team-tile-c'));
    // Lag 1 er fullt: ingen «Flytt hit» der, men lag 2 har plass.
    expect(screen.queryByTestId('create-team-move-1')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-team-move-2'));
    // c (lag 2) byttes med a (lag 1).
    await fireEvent.press(screen.getByTestId('create-team-tile-c'));
    await fireEvent.press(screen.getByTestId('create-team-tile-a'));
    expect(screen.getByTestId('create-team-card-1')).toHaveTextContent(/Spiller c/);
    expect(screen.getByTestId('create-team-card-2')).toHaveTextContent(/Spiller a/);
    // Lagene er 2 og 1 (d står uten lag), så kortet viser snittet: (11,0 + 18,1) / 2.
    expect(screen.getByTestId('create-team-hcp-1')).toHaveTextContent(/Snitt HCP14,6/);
  });

  // #3097 tillegg 5, punkt 11: «Avbryt» på stripa var 36 høy og leste på `hitSlop`.
  it('«Avbryt» på stripa er minst 44 pt', async () => {
    await render(<Harness mode="best_ball" start={players('a', 'b', 'c', 'd')} />);
    await fireEvent.press(screen.getByTestId('create-team-tile-a'));
    expectTouchTarget(screen.getByTestId('create-team-cancel').props);
  });

  it('«Tøm lag» tar alle ut, og knappene kaller videre', async () => {
    const onBalance = jest.fn();
    const onRandom = jest.fn();
    await render(<Harness mode="best_ball" start={players('a', 'b')} onBalance={onBalance} onRandom={onRandom} />);
    await fireEvent.press(screen.getByTestId('create-teams-balance'));
    await fireEvent.press(screen.getByTestId('create-teams-random'));
    expect(onBalance).toHaveBeenCalled();
    expect(onRandom).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('create-team-tile-a'));
    await fireEvent.press(screen.getByTestId('create-team-move-1'));
    await fireEvent.press(screen.getByTestId('create-teams-clear'));
    expect(screen.queryByTestId('create-team-hcp-1')).toBeNull();
  });

  it('singles matchplay: to sider, ingen trekk-knapper, og tee per spiller', async () => {
    await render(<Harness mode="singles_matchplay" start={players('a', 'b')} />);
    expect(screen.getByTestId('create-team-card-2')).toHaveTextContent(/Side 2/);
    expect(screen.queryByTestId('create-teams-random')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-team-tile-a'));
    await fireEvent.press(screen.getByTestId('create-team-move-2'));
    expect(screen.getByTestId('create-team-card-2')).toHaveTextContent(/Spiller a/);
    expect(screen.getByTestId('create-tee-sign-a')).toHaveTextContent('Herre');
  });
});

describe('flights og «Tid mellom flightene»', () => {
  const teamed = (): DraftPlayer[] =>
    ['a', 'b', 'c', 'd', 'e', 'f'].map((userId, i) => ({ userId, teeGender: 'M', teamNumber: Math.floor(i / 2) + 1 }));

  it('best ball med tre par: flightvalg per spiller, kategoritegn på raden, og starttider', async () => {
    await render(<Harness mode="best_ball" start={teamed()} />);
    expect(screen.getByTestId('create-flight-row-e')).toBeTruthy();
    // #3044, jest står på stor skrift: lagmerket og navnet får linja, og tegnene går under.
    expect(screen.getByTestId('create-flight-who-e')).toHaveStyle({ flexShrink: 0, flexBasis: '70%', minWidth: 0 });
    expect(screen.getByTestId('create-tee-sign-e')).toBeTruthy();
    expect(within(screen.getByTestId('create-flight-row-e')).getByText('Lag 3').props.maxFontSizeMultiplier).toBe(DISC_TEXT_CAP);
    // Lag 3 går i flight 2 som standard, 10 minutter etter.
    expect(screen.getByTestId('create-start-group-2')).toHaveTextContent(/Flight 2/);
    // #3044, jest står på stor skrift: klokka hadde 72 pt, og navnene går nå under den.
    expect(screen.getByTestId('create-start-group-2')).toHaveStyle({ flexWrap: 'wrap' });
    expect(screen.getByTestId('create-start-time-2')).toHaveStyle({ width: 'auto' });
    expect(screen.getByTestId('create-tee-interval-10').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('create-tee-interval-12'));
    expect(screen.getByTestId('create-tee-interval-12').props.accessibilityState).toMatchObject({ selected: true });
    // Alle i flight 1: én startgruppe, ingen starttider.
    await fireEvent.press(screen.getByTestId('create-flight-e-1'));
    await fireEvent.press(screen.getByTestId('create-flight-f-1'));
    expect(screen.queryByTestId('create-start-times')).toBeNull();
  });
});

// #3105: tee-tegnet står ved kategorien på flight-radene og i «Tee per spiller».
describe('tee-tegnet på lagskjermen (#3105)', () => {
  const GUL: TeeOption = { id: 'gul', name: 'Gul', color: 'yellow', hasMens: true, hasLadies: true, hasJuniors: true };
  const ROD: TeeOption = { id: 'rod', name: 'Rød', color: 'red', hasMens: true, hasLadies: true, hasJuniors: true };

  it('best ball: flight-raden har tee-tegnet, og arket gir en annen tee', async () => {
    const onTeeBox = jest.fn();
    const teamed = ['a', 'b'].map((userId) => ({ userId, teeGender: 'M' as const, teamNumber: 1 }));
    await render(<Harness mode="best_ball" start={teamed} tees={[GUL, ROD]} onTeeBox={onTeeBox} />);
    expect(screen.getByTestId('create-tee-chip-a')).toHaveTextContent('Gul');
    // #3044: et langt tee-navn med stor skrift skjøv «Herre» ut av kortet (jest står på 2).
    const signs = screen.getByTestId('create-tee-chip-a').parent;
    expect(StyleSheet.flatten(signs?.props.style)).toMatchObject({ flexWrap: 'wrap', maxWidth: '100%' });
    await fireEvent.press(screen.getByTestId('create-tee-chip-a'));
    await fireEvent.press(screen.getByTestId('create-tee-chip-a-option-rod'));
    expect(onTeeBox).toHaveBeenCalledWith('a', 'rod');
  });

  it('singles matchplay: «Tee per spiller» har tee-tegnet', async () => {
    await render(<Harness mode="singles_matchplay" start={[{ userId: 'a', teeGender: 'M', teamNumber: null, teeBoxId: 'rod' }]} tees={[GUL, ROD]} />);
    expect(screen.getByTestId('create-tee-chip-a')).toHaveTextContent('Rød');
  });
});

// #2479: lagkortet har et navnefelt øverst (tegningen `Nyttspill-forslag-lagnavn`).
describe('lagnavnet på kortet (#2479)', () => {
  it('best ball: feltet har «Lag N» som plassholder, skjermleser-etiketten og taket på 40 tegn', async () => {
    await render(<Harness mode="best_ball" start={players('a', 'b', 'c', 'd')} />);
    const field = screen.getByTestId('create-team-name-2');
    expect(field.props.placeholder).toBe('Lag 2');
    expect(field.props.accessibilityLabel).toBe('Navn på lag 2');
    expect(field.props.maxLength).toBe(40);
    expect(field.props.value).toBe('');
    expectTouchTarget(field.props);
    // #3044: med stor skrift gikk hintet ut av skjermen (jest står på 2).
    const hint = screen.getByText('Trykk på navnet for å endre');
    expect(StyleSheet.flatten(hint.props.style).flexShrink).toBe(1);
    expect(StyleSheet.flatten(hint.parent?.props.style).flexWrap).toBe('wrap');
  });

  it('det som skrives, står i feltet', async () => {
    await render(<Harness mode="best_ball" start={players('a', 'b', 'c', 'd')} names={{ 1: 'Slicerne' }} />);
    expect(screen.getByTestId('create-team-name-1').props.value).toBe('Slicerne');
    await fireEvent.changeText(screen.getByTestId('create-team-name-2'), 'Gutta på tur');
    expect(screen.getByTestId('create-team-name-2').props.value).toBe('Gutta på tur');
  });

  it('greensome: sidene har feltet med «Side N»', async () => {
    await render(<Harness mode="greensome_matchplay" start={players('a', 'b', 'c', 'd')} />);
    const field = screen.getByTestId('create-team-name-1');
    expect(field.props.placeholder).toBe('Side 1');
    expect(field.props.accessibilityLabel).toBe('Navn på side 1');
  });

  it('singles matchplay: en side med én plass har ikke feltet', async () => {
    await render(<Harness mode="singles_matchplay" start={players('a', 'b')} />);
    expect(screen.queryByTestId('create-team-name-1')).toBeNull();
    expect(screen.queryByText('Trykk på navnet for å endre')).toBeNull();
  });
});
