import { NextIntlClientProvider } from 'next-intl';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import messages from '@/messages/no.json';
import { ReopenScorecardButton } from './ReopenScorecardButton';

/** What the organiser is asked. A guest has no account, so somebody else has to submit. */

afterEach(() => vi.restoreAllMocks());

function question(guest?: { matesLocked: boolean }): string {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(
    <NextIntlClientProvider locale="no" messages={messages}>
      <ReopenScorecardButton reopenAction={vi.fn()} playerName="Ola" guest={guest} />
    </NextIntlClientProvider>,
  );
  fireEvent.submit(screen.getByTestId('reopen-scorecard').closest('form')!);
  return String(ask.mock.calls[0]![0]);
}

const GUEST =
  'Åpne scorekortet til Ola for redigering? Eventuell godkjenning fjernes. En i gruppa må rette det og levere på nytt.';

it.each([
  [
    'a player',
    undefined,
    'Åpne scorekortet til Ola for redigering? Eventuell godkjenning fjernes, og spilleren må levere på nytt.',
  ],
  [
    'a guest whose group may all have submitted',
    { matesLocked: true },
    `${GUEST} Har alle i gruppa levert, må du også åpne kortet til den som skal rette.`,
  ],
  ['a guest on a card the group can still enter', { matesLocked: false }, GUEST],
])('%s', (_who, guest, text) => {
  expect(question(guest)).toBe(text);
});
