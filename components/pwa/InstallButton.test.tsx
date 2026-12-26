import { Activity } from 'react';
import { expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { InstallButton } from './InstallButton';

const page = (mode: 'visible' | 'hidden') => (
  <Activity mode={mode}>
    <InstallButton />
  </Activity>
);

it('the steps are closed when the player comes back to the page', async () => {
  const { rerender } = render(page('visible'));
  await act(async () => fireEvent.click(screen.getByRole('button')));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await act(async () => rerender(page('hidden')));
  await act(async () => rerender(page('visible')));
  expect(screen.queryByRole('dialog')).toBeNull();
});
