// native/app/src/components/create/PlayersStep.test.tsx
// Type B (#3097 PR 5): spillersteget som nettets velger — kortene i nettets
// rekkefølge (du først, så sist spilt først), «Vis alle», taket, og «Tee per
// spiller» med kategoritegnet og arket (tillegg 3, kriterium 20).
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { RosterCandidate } from '../../data/createGame';
import type { TeeBoxRatings } from '../../../../../lib/games/teeRating';
import { teamLayoutFor } from '../../lib/rosterLimits';
import type { DraftPlayer } from '../../lib/wizardPayload';
import { PlayersStep } from './PlayersStep';

jest.mock('../../supabase', () => require('../../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());

function candidate(id: string, name = `Spiller ${id}`): RosterCandidate {
  return { id, name, nickname: null, hcpIndex: 18, gender: null, level: null, pending: false };
}
const me: DraftPlayer = { userId: 'me', teeGender: 'M', teamNumber: null };
const RATINGS: TeeBoxRatings = {
  slope_mens: 125,
  course_rating_mens: 70.1,
  par_total_mens: 72,
  slope_ladies: 112,
  course_rating_ladies: 64.6,
  par_total_ladies: 72,
  slope_juniors: null,
  course_rating_juniors: null,
  par_total_juniors: null,
};

async function renderStep({
  players = [me],
  candidates = [] as RosterCandidate[],
  mode = 'stableford' as const,
  lastPlayed = new Map<string, string | null>(),
  teePerPlayer = true,
  onToggle = jest.fn(),
  onTee = jest.fn(),
}: Partial<{
  players: DraftPlayer[];
  candidates: RosterCandidate[];
  mode: 'stableford' | 'best_ball' | 'singles_matchplay';
  lastPlayed: Map<string, string | null>;
  teePerPlayer: boolean;
  onToggle: jest.Mock;
  onTee: jest.Mock;
}> = {}) {
  await render(
    <PlayersStep
      candidates={candidates}
      failed={false}
      meId="me"
      self={{ name: 'Kari Nordmann', nickname: null, hcpIndex: 23.6 }}
      selfPending={false}
      mode={mode}
      players={players}
      teamLayout={teamLayoutFor(mode, false)}
      teeAvailability={{ M: true, D: true, J: false }}
      teeRatings={RATINGS}
      teePerPlayer={teePerPlayer}
      lastPlayed={lastPlayed}
      onToggle={onToggle}
      onTee={onTee}
      onRetry={jest.fn()}
      guests={[]}
      inviteEmails={[]}
      onAddGuest={jest.fn()}
      onAddEmail={jest.fn()}
      onRemoveEmail={jest.fn()}
    />,
  );
  return { onToggle, onTee };
}

const cardOrder = () =>
  within(screen.getByTestId('create-player-grid'))
    .getAllByTestId(/^create-player-[^-]+$/)
    .map((el) => String(el.props.testID).replace('create-player-', ''));

describe('kortene', () => {
  it('du først, så sist spilt først, så resten etter navn', async () => {
    await renderStep({
      candidates: [candidate('a', 'Åse'), candidate('b', 'Bjørn'), candidate('c', 'Carl')],
      lastPlayed: new Map([['c', '2026-11-01T10:00:00Z'], ['a', '2026-12-01T10:00:00Z']]),
    });
    expect(cardOrder()).toEqual(['me', 'a', 'c', 'b']);
    expect(screen.getByTestId('create-players-kicker')).toHaveTextContent('Vennene dine · sist spilt først');
  });

  it('ditt kort er valgt og kan ikke tas bort; et trykk velger en annen', async () => {
    const { onToggle } = await renderStep({ candidates: [candidate('a')] });
    expect(screen.getByTestId('create-player-me').props.accessibilityState).toMatchObject({
      checked: true,
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('create-player-a'));
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });

  // Evaluatoren (#3097): (350 − 3 × 8) / 4 = 81,5 ble litt for bredt, og Yoga
  // brøt linja etter tre kort. Bredden rundes ned, så fire står på én rad.
  it('fire kort får plass på én rad på en vanlig telefon (390 pt minus 2 × 20)', async () => {
    await renderStep({ candidates: [candidate('a'), candidate('b'), candidate('c')] });
    const grid = screen.getByTestId('create-player-grid');
    await act(async () => {
      grid.props.onLayout({ nativeEvent: { layout: { width: 350, height: 0, x: 0, y: 0 } } });
    });
    const width = StyleSheet.flatten(screen.getByTestId('create-player-me').props.style).width as number;
    expect(Number.isInteger(width)).toBe(true);
    expect(4 * width + 3 * 8).toBeLessThanOrEqual(350);
    expect(5 * width + 4 * 8).toBeGreaterThan(350);
  });

  it('over 16 kort folder seg bak «Vis alle N»', async () => {
    const many = Array.from({ length: 20 }, (_, i) => candidate(`p${i + 10}`));
    await renderStep({ candidates: many });
    expect(cardOrder()).toHaveLength(16);
    expect(screen.getByTestId('create-players-show-all')).toHaveTextContent('Vis alle 21');
    await fireEvent.press(screen.getByTestId('create-players-show-all'));
    expect(cardOrder()).toHaveLength(21);
  });

  it('ved taket er de uvalgte kortene grå', async () => {
    await renderStep({
      mode: 'singles_matchplay',
      candidates: [candidate('a'), candidate('b')],
      players: [me, { userId: 'a', teeGender: 'M', teamNumber: null }],
    });
    expect(screen.getByTestId('create-player-b').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-roster-cap')).toBeTruthy();
  });
});

describe('«Tee per spiller» med kategoritegnet (kriterium 20)', () => {
  it('raden viser kategorien, og arket bytter den', async () => {
    const { onTee } = await renderStep();
    const sign = screen.getByTestId('create-tee-sign-me');
    expect(sign).toHaveTextContent('Herre');
    await fireEvent.press(sign);
    expect(screen.getByTestId('create-tee-sign-me-sheet')).toBeTruthy();
    expect(screen.getByTestId('create-tee-sign-me-option-M')).toHaveTextContent(/CR 70,1 · Slope 125/);
    // 23,6 × 125 / 113 + (70,1 − 72) = 24,2 → 24.
    expect(screen.getByTestId('create-tee-sign-me-handicap')).toHaveTextContent('Banehandicap blir 24');
    expect(screen.getByTestId('create-tee-sign-me-option-J').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-tee-sign-me-option-J')).toHaveTextContent(/mangler rating/);
    await fireEvent.press(screen.getByTestId('create-tee-sign-me-option-D'));
    expect(onTee).toHaveBeenCalledWith('me', 'D');
  });

  it('formater med lagskjerm har ikke tee-raden her', async () => {
    await renderStep({ mode: 'best_ball', teePerPlayer: false });
    expect(screen.queryByTestId('create-tee-per-player')).toBeNull();
  });
});
