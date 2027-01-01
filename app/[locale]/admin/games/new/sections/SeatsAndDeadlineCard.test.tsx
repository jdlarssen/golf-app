import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { GameFormState } from '../useGameFormState';
import { SeatsAndDeadlineCard } from './SeatsAndDeadlineCard';

// #3199 — Type B: a format that seats a fixed number never says «Ingen grense».
function card(
  over: Pick<GameFormState, 'gameMode' | 'teamSize' | 'registrationCapForSave'> & Partial<GameFormState>,
) {
  const state: Partial<GameFormState> = {
    registrationMode: 'open',
    registrationType: 'solo',
    signupDeadline: '',
    scheduledTeeOffAt: '',
    waitlistEnabled: false,
    setRegistrationCap: vi.fn(),
    setSignupDeadline: vi.fn(),
    setWaitlistEnabled: vi.fn(),
    ...over,
  };
  render(<SeatsAndDeadlineCard state={state as GameFormState} />);
  return screen.getByTestId('seats-and-deadline');
}

describe('«Antall plasser» without a number of your own', () => {
  it.each([
    ['mini_cup', 1, 'Formatet tar høyst 4 spillere'],
    ['wolf', 1, 'Formatet tar høyst 5 spillere'],
    ['stableford', 1, 'Ingen grense'],
  ] as const)('%s: %s per side → %s', (gameMode, teamSize, text) => {
    expect(card({ gameMode, teamSize, registrationCapForSave: null })).toHaveTextContent(text);
  });

  it('says the flights, not the format, once a number is chosen', () => {
    const shown = card({ gameMode: 'mini_cup', teamSize: 1, registrationCapForSave: 4 });
    expect(shown).toHaveTextContent('1 flight à 4');
    expect(shown).not.toHaveTextContent('Formatet tar');
  });
});

describe('a deadline the save would refuse', () => {
  const solo = { gameMode: 'stableford', teamSize: 1, registrationCapForSave: null } as const;
  it('says so on the row', () => {
    const shown = card({ ...solo, signupDeadline: '2020-01-01T09:00', signupDeadlineBlocked: true });
    expect(shown).toHaveTextContent('må være fram i tid');
  });
  it('a deadline that is fine stands alone', () => {
    const shown = card({ ...solo, signupDeadline: '2020-01-01T09:00', signupDeadlineBlocked: false });
    expect(shown).not.toHaveTextContent('må være fram i tid');
  });
});
