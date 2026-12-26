import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

// #2214: the server gate (co_player_locked) is unit-tested in
// lib/league/actions.test.ts. This is the picker's end: a co-player who has
// delivered the round or is playing it cannot be ticked.
vi.mock('@/lib/league/actions', () => ({
  startLeagueRoundFlight: vi.fn(async () => ({ error: '' })),
}));

import { startLeagueRoundFlight } from '@/lib/league/actions';
import { RoundStartClient, type RoundCoPlayer } from './RoundStartClient';

const player = (userId: string, lock: RoundCoPlayer['lock']): RoundCoPlayer => ({
  userId,
  name: userId,
  nickname: null,
  acceptedAt: '2026-06-01T00:00:00Z',
  hasPlayed: false,
  lock,
});

describe('RoundStartClient — locked co-players (#2214)', () => {
  it('marks delivered and in-progress co-players as locked and never selects them', () => {
    render(
      <RoundStartClient
        roundId="r1"
        coPlayers={[player('FREE', null), player('DONE', 'delivered'), player('BUSY', 'in_progress')]}
        isSimulator={false}
      />,
    );
    const row = (id: string) => screen.getByTestId(`liga-round-start-player-${id}`);
    const box = (id: string) => row(id).querySelector('input') as HTMLInputElement;
    const submit = screen.getByTestId('liga-round-start-submit') as HTMLButtonElement;

    // Clicking only the locked rows selects nobody: the submit stays disabled
    // (it is enabled by a non-empty selection, so it reads the real state).
    fireEvent.click(row('DONE'));
    fireEvent.click(row('BUSY'));
    const afterLocked = submit.disabled;
    fireEvent.click(row('FREE'));

    expect({
      afterLocked,
      afterFree: submit.disabled,
      free: [row('FREE').getAttribute('aria-disabled'), row('FREE').getAttribute('data-locked'), box('FREE').checked],
      done: [row('DONE').getAttribute('aria-disabled'), row('DONE').getAttribute('data-locked'), box('DONE').checked],
      busy: [row('BUSY').getAttribute('aria-disabled'), row('BUSY').getAttribute('data-locked'), box('BUSY').checked],
    }).toEqual({
      afterLocked: true,
      afterFree: false,
      free: [null, null, true],
      done: ['true', 'delivered', false],
      busy: ['true', 'in_progress', false],
    });

    // #2638: in a simulator league the same picker is optional — nobody
    // ticked, and the submit is enabled once the setup is confirmed
    // (minFlightPlayers(true) = 1; the confirmation is #2666).
    cleanup();
    render(<RoundStartClient roundId="r1" coPlayers={[player('FREE', null)]} isSimulator />);
    fireEvent.click(screen.getByTestId('liga-round-start-confirm'));
    expect((screen.getByTestId('liga-round-start-submit') as HTMLButtonElement).disabled).toBe(false);

    // The orchestrator's review: a flight holds MAX_FLIGHT_PLAYERS, so with
    // MAX_CO_PLAYERS ticked the free rows left are disabled and cannot be ticked.
    cleanup();
    render(
      <RoundStartClient roundId="r1" coPlayers={['P1', 'P2', 'P3', 'P4'].map((id) => player(id, null))} isSimulator />,
    );
    const ticked = () => ['P1', 'P2', 'P3', 'P4'].filter((id) => box(id).checked);
    for (const id of ['P1', 'P2', 'P3', 'P4']) fireEvent.click(row(id));
    const full = {
      ticked: ticked(),
      fourth: [row('P4').getAttribute('aria-disabled'), row('P4').getAttribute('data-full'), box('P4').disabled],
    };
    // A ticked row can still be removed, and then the free one can be ticked.
    fireEvent.click(row('P1'));
    fireEvent.click(row('P4'));
    expect({ full, afterSwap: ticked() }).toEqual({
      full: { ticked: ['P1', 'P2', 'P3'], fourth: ['true', 'true', true] },
      afterSwap: ['P2', 'P3', 'P4'],
    });
  });
});

// #2666 (artboards 9a/9b): the start is locked until the player confirms the
// Trackman setup; a regular league has no such box.
describe('RoundStartClient — Trackman confirmation (#2666)', () => {
  const submit = () => screen.getByTestId('liga-round-start-submit') as HTMLButtonElement;
  const confirmBox = () => screen.getByTestId('liga-round-start-confirm').querySelector('input') as HTMLInputElement;

  it('a simulator league locks «Start runden» until the box is ticked, and again when it is cleared', () => {
    render(<RoundStartClient roundId="r1" coPlayers={[player('FREE', null)]} isSimulator />);
    const steps = [submit().disabled];
    fireEvent.click(screen.getByTestId('liga-round-start-confirm'));
    steps.push(submit().disabled, confirmBox().checked);
    fireEvent.click(screen.getByTestId('liga-round-start-confirm'));
    steps.push(submit().disabled, confirmBox().checked);
    expect(steps).toEqual([true, false, true, true, false]);
  });

  it('the box does not stand in for the marker rule: a regular league has no box and still needs a co-player', () => {
    render(<RoundStartClient roundId="r1" coPlayers={[player('FREE', null)]} isSimulator={false} />);
    expect(screen.queryByTestId('liga-round-start-confirm')).toBeNull();
    expect(submit().disabled).toBe(true);
    fireEvent.click(screen.getByTestId('liga-round-start-player-FREE'));
    expect(submit().disabled).toBe(false);
  });
});

describe('RoundStartClient — a chosen co-player who starts a round elsewhere', () => {
  it('is no longer counted or sent', async () => {
    const view = (olaLock: RoundCoPlayer['lock']) => (
      <RoundStartClient
        roundId="r1"
        coPlayers={[player('OLA', olaLock), player('NINA', null)]}
        isSimulator={false}
      />
    );
    const submit = () => screen.getByTestId('liga-round-start-submit') as HTMLButtonElement;
    const { rerender } = render(view(null));
    fireEvent.click(screen.getByTestId('liga-round-start-player-OLA'));
    expect(submit().disabled).toBe(false);
    rerender(view('in_progress'));
    expect(submit().disabled).toBe(true);

    fireEvent.click(screen.getByTestId('liga-round-start-player-NINA'));
    await act(async () => fireEvent.click(submit()));
    expect(startLeagueRoundFlight).toHaveBeenCalledExactlyOnceWith('r1', ['NINA']);
  });
});

describe('RoundStartClient — a long co-player list (#2666)', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => player(`P${i}`, null));
  const shown = () =>
    screen.queryAllByTestId(/^liga-round-start-player-/).map((el) => el.getAttribute('data-testid')!.replace('liga-round-start-player-', ''));

  it('lists six rows with the ones who delivered last, and «Vis alle» opens the rest', () => {
    render(
      <RoundStartClient
        roundId="r1"
        coPlayers={[player('DONE', 'delivered'), ...many(8)]}
        isSimulator
      />,
    );
    expect(shown()).toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'P5']);
    fireEvent.click(screen.getByTestId('liga-round-start-show-all'));
    expect(shown()).toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'DONE']);
  });

  it('a search lists every match, finds a locked player, and says so when nobody matches', () => {
    render(
      <RoundStartClient
        roundId="r1"
        coPlayers={[{ ...player('DONE', 'delivered'), name: 'Sondre' }, ...many(8)]}
        isSimulator
      />,
    );
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'sond' } });
    expect(shown()).toEqual(['DONE']);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'finnes ikke' } });
    expect([shown(), screen.getByTestId('liga-round-start-no-match') !== null]).toEqual([[], true]);
  });

  it('a short list has no search field and no «Vis alle»', () => {
    render(<RoundStartClient roundId="r1" coPlayers={many(6)} isSimulator />);
    expect([screen.queryByRole('searchbox'), screen.queryByTestId('liga-round-start-show-all')]).toEqual([null, null]);
  });

  it('a ticked player stays on screen when the list is cut', () => {
    render(<RoundStartClient roundId="r1" coPlayers={many(9)} isSimulator />);
    fireEvent.click(screen.getByTestId('liga-round-start-show-all'));
    fireEvent.click(screen.getByTestId('liga-round-start-player-P8'));
    fireEvent.click(screen.getByTestId('liga-round-start-show-all'));
    expect(shown()).toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P8']);
  });
});

// #2666: on the owner's phone in night mode the rows showed their daytime
// background with night text: a colour transition on a row whose --surface
// token flips with the theme runs from the light value, and a transition that
// is held (a sheet still opening) leaves the row light. The search field has
// no transition and was right. Rows and the confirm box paint at once.
describe('RoundStartClient — no colour transition on the rows (#2666)', () => {
  it('the rows and the confirm box carry no transition class', () => {
    render(
      <RoundStartClient roundId="r1" coPlayers={[player('FREE', null), player('DONE', 'delivered')]} isSimulator />,
    );
    const nodes = [
      screen.getByTestId('liga-round-start-player-FREE'),
      screen.getByTestId('liga-round-start-player-DONE'),
      screen.getByTestId('liga-round-start-confirm'),
    ];
    for (const node of nodes) {
      expect(node.className).not.toMatch(/transition/);
      expect(node.querySelector('span[aria-hidden]')!.className).not.toMatch(/transition/);
    }
  });
});

