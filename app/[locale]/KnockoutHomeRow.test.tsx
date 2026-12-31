import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { MyKnockout } from '@/lib/knockout/wire';
import { KnockoutHomeRow } from './KnockoutHomeRow';

// #3199 (Type B): a knockout on the home page. What the row says in each state is the
// app's suite (`native/app/src/lib/knockoutHome.test.ts`): both ask `knockoutHomeRow`.
const ball = { round: 2, ball: 1, status: 'scheduled', teeOffAt: '2027-10-10T07:20:00Z', timeZone: 'Europe/Oslo' } as const;
const KNOCKOUT: MyKnockout = {
  id: 'k1', name: 'Helgecupen', size: 8, state: 'round2', isOrganiser: false, gameIds: [],
  step: { kind: 'match', round: 2, ball: 1, gameId: 'g', matchId: 'final', name: { name: 'final' }, opponent: { userId: 'eva' } },
  opponentName: 'Eva', ball, round2: ball, hasOpenMatch: false,
};
const show = async (over: Partial<MyKnockout>) => render(await KnockoutHomeRow({ knockout: { ...KNOCKOUT, ...over } }));

it('says who you meet and when, and leads to the whole knockout', async () => {
  await show({});
  const link = screen.getByRole('link', { name: /Du møter Eva i finalen/ });
  expect(link).toHaveAttribute('href', '/sluttspill/k1');
  expect(link).toHaveTextContent('Helgecupen · søndag 10.10 kl. 09:20');
});

it('has the ball the opponent comes from while that ball is out', async () => {
  const step = { ...KNOCKOUT.step, gameId: null, opponent: { rank: 1, ball: 2 } } as MyKnockout['step'];
  await show({ state: 'round1', step, opponentName: null, round2: null });
  expect(screen.getByRole('link')).toHaveTextContent('Du møter vinneren av ball B i finalen');
});

it('has the place of somebody who is finished after round 1', async () => {
  await show({ step: { kind: 'done', place: 5, shared: true } });
  expect(screen.getByRole('link')).toHaveTextContent('Ferdig. Delt 5. plassHelgecupen · runde 2 spilles søndag 10.10');
});

it.each<[string, Partial<MyKnockout>, string]>([
  ['round 2', { state: 'round1_done' }, 'Runde 1 er ferdig. Sett opp runde 2Helgecupen · du setter den opp i appen'],
  ['a match', { state: 'round1', hasOpenMatch: true }, 'En match har ingen vinner ennåHelgecupen · du avgjør den i appen'],
])('tells the organiser that %s is done in the app', async (_what, over, text) => {
  await show({ isOrganiser: true, ...over });
  expect(screen.getByRole('link')).toHaveTextContent(text);
});
