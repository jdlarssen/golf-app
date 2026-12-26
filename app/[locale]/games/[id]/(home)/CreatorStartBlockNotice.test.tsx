import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { CreatorStartBlockNotice } from './CreatorStartBlockNotice';

// #3174: the same way out as the start card in the Sekretariat.
it.each([
  ['player_outside_matches', '/games/g1/spillere'],
  ['incomplete_sides', undefined],
] as const)('%s: the link to the player list', async (reason, href) => {
  render(await CreatorStartBlockNotice({ block: { reason }, gameId: 'g1' }));
  expect(screen.getByTestId('creator-start-block-notice')).toHaveTextContent('Runden starter ikke før dette er ordnet:');
  expect(screen.queryByRole('link')?.getAttribute('href')).toBe(href);
});
