import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SkinsSetup } from './SkinsSetup';
import { WolfSetup } from './WolfSetup';

// Type C (#3174): the note about hole 1 in both setups. When it is shown is
// Type A in `lib/games/startHoleNote.test.ts`.
it.each([
  ['skins', SkinsSetup],
  ['wolf', WolfSetup],
] as const)('%s: the note follows «Shotgun-start»', (_mode, Setup) => {
  const setup = (startType: 'first_tee' | 'shotgun') => (
    <Setup scoring="net" onScoringChange={vi.fn()} startType={startType} />
  );
  const { rerender } = render(setup('first_tee'));
  expect(screen.getByTestId('start-hole-note')).toHaveTextContent('hull 1');
  rerender(setup('shotgun'));
  expect(screen.queryByTestId('start-hole-note')).not.toBeInTheDocument();
});
