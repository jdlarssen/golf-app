import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { CreatorStartBlockNotice } from './CreatorStartBlockNotice';

// #3174: the same way out as the start card in the Sekretariat.
it.each([
  ['player_outside_matches', false, 'Runden', '/games/g1/spillere'],
  ['incomplete_sides', false, 'Runden', undefined],
  ['incomplete_sides', true, 'Matchen', undefined],
] as const)('%s on a match of a round (%s): %s waits, and the link to the player list', async (reason, isMatch, what, href) => {
  render(await CreatorStartBlockNotice({ block: { reason }, gameId: 'g1', isMatch }));
  expect(screen.getByTestId('creator-start-block-notice')).toHaveTextContent(`${what} starter ikke før dette er ordnet:`);
  expect(screen.queryByRole('link')?.getAttribute('href')).toBe(href);
});
