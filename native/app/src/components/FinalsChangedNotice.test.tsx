// #3199: varselet når en retting på hull 1–9 bytter finalistene. Type B.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { Context } from 'react';
import type { GameBundle } from '../data/gameBundle';
import { ballSetup, cupBundle, cupScores } from '../test/miniCupFixtures';
import { FinalsChangedNotice } from './FinalsChangedNotice';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);

// Hvilken skjerm som er øverst, står rundt varselet, så to i samme test kan ha hvert sitt svar.
jest.mock('@react-navigation/native', () => {
  const { createContext, useContext } = require('react');
  const Focus = createContext(true);
  return { Focus, useIsFocused: () => useContext(Focus) };
});
const { Focus } = require('@react-navigation/native') as { Focus: Context<boolean> };

/** Selma er 1 opp etter ni hull, for Aksel har 6 på hull 8. Med 4 er det likt, og Aksel vant et hull sist. */
const card = (akselOn8: 4 | 6, through: number) =>
  cupScores({
    through,
    lost: { selma: [3], aksel: akselOn8 === 6 ? [1, 8, 8] : [1], tuva: [2], even: [8] },
  });

const CHANGED =
  'Finalen er endret. Nå møtes Aksel og Tuva i finalen, og Selma og Even i bronsefinalen.';
const CHANGED_BACK =
  'Finalen er endret. Nå møtes Selma og Tuva i finalen, og Aksel og Even i bronsefinalen.';

let round = 0;
/** Hver test har sin egen runde: minnet på telefonen er per runde. */
function newRound(game: Parameters<typeof cupBundle>[0] = {}) {
  round += 1;
  return cupBundle({ ...game, game: { id: `runde-${round}`, ...game.game } }) as GameBundle;
}

async function open(bundle: GameBundle, scores: ReturnType<typeof cupScores>) {
  const view = await render(<FinalsChangedNotice bundle={bundle} scores={scores} />);
  await act(async () => undefined);
  return {
    close: () => view.unmount(),
    show: async (next: ReturnType<typeof cupScores>, nextBundle = bundle) => {
      await view.rerender(<FinalsChangedNotice bundle={nextBundle} scores={next} />);
      await act(async () => undefined);
    },
  };
}

const notice = () => screen.queryByTestId('finals-changed');

describe('varselet om at finalen er endret', () => {
  it('sier hvem som møtes nå, når hull 8 rettes etter at finalen er i gang', async () => {
    const page = await open(newRound(), card(6, 9));
    await page.show(card(6, 11));
    expect(notice()).toBeNull();

    await page.show(card(4, 11));
    expect(screen.getByText(CHANGED)).toBeTruthy();
    expect(screen.getByText('Et tall på hull 1–9 er endret.')).toBeTruthy();
  });

  it.each([
    [8, 1, 1, 'Semifinalen er endret. Nå møtes Aksel og Tuva i semifinalen, og Selma og Even i plasskampen.'],
    [16, 1, 3, 'Kvartfinalen er endret. Nå møtes Aksel og Tuva i kvartfinalen, og Selma og Even i plasskampen.'],
    [16, 2, 1, CHANGED],
    [16, 2, 2, 'Kampen om 5. plass er endret. Nå møtes Aksel og Tuva i kampen om 5. plass, og Selma og Even i kampen om 7. plass.'],
  ] as const)('i et sluttspill for %i, runde %i, ball %i har matchene sine egne navn', async (size, nr, ball, text) => {
    const page = await open(newRound({ game: { modeConfig: ballSetup(size, nr, ball) } }), card(6, 11));
    await page.show(card(4, 11));
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('har arrangøren endret hvem som går videre, sier varselet ikke at et tall er endret', async () => {
    // Aksel mangler hull 8, så arrangøren har avgjort matchen mot Selma.
    const scores = card(6, 11).filter((row) => row.userId !== 'aksel' || row.holeNumber !== 8);
    const bundle = newRound();
    const wonBy = (seat: number) =>
      ({ ...bundle, game: { ...bundle.game, modeConfig: { ...ballSetup(8, 1, 1), awarded: [{ match: 'sf1', seat }] } } }) as GameBundle;
    const page = await open(wonBy(1), scores);
    await page.show(scores, wonBy(2));
    expect(screen.getByText(/^Semifinalen er endret\. Nå møtes Aksel og Tuva/)).toBeTruthy();
    expect(screen.queryByText('Et tall på hull 1–9 er endret.')).toBeNull();
  });

  it('tier når ingen har ført hull 10, også etterpå', async () => {
    const page = await open(newRound(), card(6, 9));
    await page.show(card(4, 9));
    expect(notice()).toBeNull();
    await page.show(card(4, 10));
    expect(notice()).toBeNull();
  });

  it('et tømt hull 10 er ikke ført', async () => {
    const cleared = (akselOn8: 4 | 6) =>
      card(akselOn8, 10).map((row) => (row.holeNumber === 10 ? { ...row, strokes: null } : row));
    const page = await open(newRound(), cleared(6));
    await page.show(cleared(4));
    expect(notice()).toBeNull();
  });

  it('er borte når spilleren har lukket det, og kommer igjen når tallet rettes tilbake', async () => {
    const bundle = newRound();
    const first = await open(bundle, card(6, 11));
    await first.show(card(4, 11));
    await fireEvent.press(screen.getByTestId('finals-changed-dismiss'));
    expect(notice()).toBeNull();
    await first.close();

    const again = await open(bundle, card(4, 11));
    expect(notice()).toBeNull();
    await again.show(card(6, 11));
    expect(screen.getByText(CHANGED_BACK)).toBeTruthy();
  });

  it('står til det er lukket, også når siden åpnes på nytt', async () => {
    const bundle = newRound();
    const first = await open(bundle, card(6, 11));
    await first.show(card(4, 11));
    await first.close();
    await open(bundle, card(4, 11));
    expect(screen.getByText(CHANGED)).toBeTruthy();
  });

  it('lukket på én skjerm er lukket på skjermen under', async () => {
    const bundle = newRound();
    const both = (scores: ReturnType<typeof cupScores>) => (
      <>
        <FinalsChangedNotice bundle={bundle} scores={scores} />
        <FinalsChangedNotice bundle={bundle} scores={scores} />
      </>
    );
    const view = await render(both(card(6, 11)));
    await act(async () => undefined);
    await view.rerender(both(card(4, 11)));
    expect(screen.getAllByTestId('finals-changed')).toHaveLength(2);
    await fireEvent.press(screen.getAllByTestId('finals-changed-dismiss')[0]);
    expect(notice()).toBeNull();
  });

  // Skjermene leser slagene hver for seg, så de kan være uenige et øyeblikk.
  const stacked = (bundle: GameBundle, top: ReturnType<typeof cupScores>, under: ReturnType<typeof cupScores>) => (
    <>
      <Focus.Provider value={false}>
        <FinalsChangedNotice bundle={bundle} scores={under} />
      </Focus.Provider>
      <Focus.Provider value>
        <FinalsChangedNotice bundle={bundle} scores={top} />
      </Focus.Provider>
    </>
  );
  const stored = (bundle: GameBundle) => AsyncStorage.getItem(`torny:finals:${bundle.game.id}`);

  it('en skjerm under med gamle slag lagrer ikke over den øverste', async () => {
    const bundle = newRound();
    const view = await render(stacked(bundle, card(6, 9), card(6, 9)));
    await act(async () => undefined);
    await view.rerender(stacked(bundle, card(4, 9), card(6, 9)));
    await act(async () => undefined);
    expect(await stored(bundle)).toBe('aksel,tuva,selma,even');
    expect(notice()).toBeNull();
  });

  it('ett trykk lukker varselet, også når skjermen under har gamle slag', async () => {
    const bundle = newRound();
    const view = await render(stacked(bundle, card(6, 9), card(6, 9)));
    await act(async () => undefined);
    await view.rerender(stacked(bundle, card(4, 11), card(6, 9)));
    expect(screen.getAllByTestId('finals-changed')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('finals-changed-dismiss'));
    expect(notice()).toBeNull();
    expect(await stored(bundle)).toBe('aksel,tuva,selma,even');
  });

  it('venter mens en semifinale er åpen, og sier bare fra om finalistene ble andre', async () => {
    const without8 = (through: number) =>
      card(6, through).filter((row) => row.userId !== 'aksel' || row.holeNumber !== 8);
    const page = await open(newRound(), card(6, 11));
    await page.show(without8(11));
    expect(notice()).toBeNull();
    await page.show(card(6, 11));
    expect(notice()).toBeNull();
    await page.show(without8(11));
    await page.show(card(4, 11));
    expect(screen.getByText(CHANGED)).toBeTruthy();
  });

  it('en telefon som aldri har vist finalen, får ikke noe varsel', async () => {
    await open(newRound(), card(4, 11));
    expect(notice()).toBeNull();
  });

  it('husker finalistene etter at appen er startet på nytt', async () => {
    const bundle = newRound();
    await AsyncStorage.setItem(`torny:finals:${bundle.game.id}`, 'selma,tuva,aksel,even');
    await open(bundle, card(4, 11));
    expect(screen.getByText(CHANGED)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('finals-changed-dismiss'));
    expect(await AsyncStorage.getItem(`torny:finals:${bundle.game.id}`)).toBe('aksel,tuva,selma,even');
  });

  it('en ferdig runde har ingen finale som møtes nå', async () => {
    const bundle = newRound();
    const page = await open(bundle, card(6, 18));
    await page.show(card(4, 18), { ...bundle, game: { ...bundle.game, status: 'finished' } });
    expect(notice()).toBeNull();
  });

  it('to som heter det samme, får mer av navnet', async () => {
    const base = newRound();
    const bundle = {
      ...base,
      players: base.players.map((p) => (p.userId === 'tuva' ? { ...p, name: 'Aksel Moe' } : p)),
    };
    const page = await open(bundle, card(6, 11));
    await page.show(card(4, 11));
    expect(screen.getByText(/Nå møtes Aksel Berg og Aksel Moe i finalen, og Selma og Even/)).toBeTruthy();
  });
});
