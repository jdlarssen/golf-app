import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '@/messages/no.json';
import { SurveyDone } from './SurveyDone';

// #3044 (Type C): the ways on from the receipt.
const show = (state: 'answered' | 'already' | 'closed') =>
  render(
    <NextIntlClientProvider locale="nb" messages={messages}>
      <SurveyDone state={state} leagueId="l1" closesAt={Date.parse('2027-04-11T21:59:59Z')} />
    </NextIntlClientProvider>,
  );
const links = () => screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);

describe('SurveyDone', () => {
  it.each(['answered', 'already'] as const)('%s: to the league, and then a game of your own', (state) => {
    show(state);
    expect(links()).toEqual([
      ['Til ligaen', '/liga/l1'],
      ['Opprett spill', '/opprett-spill'],
    ]);
  });

  it('closed: only to the league', () => {
    show('closed');
    expect(links()).toEqual([['Til ligaen', '/liga/l1']]);
  });
});
