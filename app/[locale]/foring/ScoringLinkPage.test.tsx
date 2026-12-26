import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { LinkCard, LinkState, StrokeEntry } from '@/lib/scoringLink/types';
import { withLink, type StoredLink } from '@/lib/scoringLink/storedLink';
import { ScoringLinkPage } from './ScoringLinkPage';
import { SyncStatus } from './SyncStatus';

/**
 * Type C (#3174, artboard 09): which of the page's screens a state gives, and
 * who can be entered and delivered for. Numbers, the queue and the texts for
 * the dates have their own tests in lib/scoringLink.
 */

const pars = Array(18).fill(4);
const player = (id: string, isGuest: boolean, delivered: boolean) => ({
  id,
  name: id,
  isGuest,
  delivered,
  pars,
  strokes: {},
});
const card: LinkCard = {
  id: 'card',
  cupName: 'Vårcupen',
  group: 'Gruppe 1',
  teeOffAt: null,
  timezone: 'Europe/Oslo',
  strokeIndexes: pars,
  players: [player('Selma', false, false), player('Aksel', false, true), player('Even', true, false)],
};

let answer: LinkState | 'offline';
/** What the server says when the guest's card is sent in. */
let onDeliver: () => Response;

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = `#${'k'.repeat(27)}`;
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
    if (answer === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
    if (path.endsWith('/lever')) return Promise.resolve(onDeliver());
    if (!path.endsWith('/slag')) {
      return Promise.resolve(
        new Response(JSON.stringify(answer), { status: answer.state === 'link_off' ? 404 : 200 }),
      );
    }
    const { strokes } = JSON.parse(String(init.body)) as { strokes: StrokeEntry[] };
    const outcomes = strokes.map(({ playerId, hole }) => ({ playerId, hole, outcome: 'not_started' }));
    return Promise.resolve(new Response(JSON.stringify({ outcomes, link: answer })));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

async function open(state: LinkState | 'offline') {
  answer = state;
  await act(async () => {
    render(<ScoringLinkPage />);
  });
}

it.each<[string, LinkState | 'offline', number]>([
  ['link off', { state: 'link_off' }, 0],
  ['finished', { state: 'finished' }, 0],
  ['not started', { state: 'not_started', card }, 0],
  ['no contact and nothing on the phone', 'offline', 1],
])('%s: a heading and no scoring', async (_, state, buttons) => {
  await open(state);
  expect(screen.getAllByRole('heading')).toHaveLength(1);
  expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  expect(screen.queryAllByRole('button')).toHaveLength(buttons);
});

it('enters par first, locks a delivered card, and delivers for the guest only', async () => {
  await open({ state: 'active', card });
  const row = (name: string) =>
    screen.getAllByRole('listitem').find((item) => item.textContent!.includes(name))!;

  const [minus, plus] = within(row('Even')).getAllByRole('button');
  fireEvent.click(plus!);
  expect(within(row('Even')).getByText('4')).toBeInTheDocument();
  fireEvent.click(minus!);
  expect(within(row('Even')).getByText('3')).toBeInTheDocument();
  within(row('Aksel')).getAllByRole('button').forEach((button) => expect(button).toBeDisabled());

  // The last hole leads to the delivery, with one button for the guest.
  const next = () => screen.getAllByRole('button').at(-1)!;
  for (let hole = 1; hole <= 18; hole++) fireEvent.click(next());
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Even');
  expect(screen.getAllByRole('button')[0]).toHaveTextContent('Even');
});

it.each([
  ['a guest can deliver', false, 4],
  ['the guest has delivered, and a player with an account has holes left', true, 3],
])('%s: what a delivery does is said only while there is a card to deliver', async (_, delivered, sentences) => {
  await open({ state: 'active', card: { ...card, players: [player('Selma', false, false), player('Even', true, delivered)] } });
  for (let hole = 1; hole <= 18; hole++) fireEvent.click(screen.getAllByRole('button').at(-1)!);
  const missing = screen.getByRole('heading').nextElementSibling!.textContent!;
  expect(missing).toMatch(/^Hull 1, 2,.* og 18 mangler slag\./);
  expect(missing.match(/\./g)).toHaveLength(sentences);
  // #3174: the card belongs to a cup round, so an empty hole can leave a match open.
  expect(missing).toContain('matchen kan bli stående uten vinner. Plukket noen opp ballen, fører du scoren de ville fått.');
});

it('stays on the hole when its last player gets a number', async () => {
  await open({ state: 'active', card });
  const heading = screen.getByRole('heading').textContent;
  for (const name of ['Selma', 'Even']) {
    const row = screen.getAllByRole('listitem').find((item) => item.textContent!.includes(name))!;
    fireEvent.click(within(row).getAllByRole('button')[1]!);
  }
  expect(screen.getByRole('heading')).toHaveTextContent(heading!);
});

it('says that strokes wait when the round turns out not to have started', async () => {
  await open({ state: 'active', card });
  const row = screen.getAllByRole('listitem').find((item) => item.textContent!.includes('Even'))!;
  fireEvent.click(within(row).getAllByRole('button')[1]!);
  cleanup();
  await open({ state: 'not_started', card });
  const lines = screen.getByRole('heading').parentElement!.querySelectorAll('p');
  expect([...lines].at(-1)).toHaveTextContent(/1/);
});

it('says which holes to enter again when the round was changed under strokes that wait', async () => {
  const teams = [{ name: 'Furu', ownerId: 'Even', playerIds: ['Even', 'Selma'] }];
  await open({ state: 'active', card: { ...card, teams, holeGames: Array(18).fill(['foursomes']) } });
  answer = 'offline';
  fireEvent.click(within(screen.getAllByRole('listitem')[0]).getAllByRole('button')[1]!);
  cleanup();
  await open({ state: 'active', card: { ...card, id: 'new', teams, holeGames: Array(18).fill(['singles']) } });
  expect(screen.getByRole('status')).toHaveTextContent('Før hull 1 på nytt');
  expect(screen.getByRole('status')).not.toHaveTextContent('Alle slag er sendt.');
  // Until nobody lacks a number there. Aksel has delivered.
  fireEvent.click(screen.getByRole('button', { name: 'Forrige hull' }));
  for (const name of ['Selma', 'Even']) {
    expect(screen.getByRole('status')).toHaveTextContent('Før hull 1 på nytt');
    const row = screen.getAllByRole('listitem').find((item) => item.textContent!.includes(name))!;
    fireEvent.click(within(row).getAllByRole('button')[1]!);
  }
  expect(screen.getByRole('status')).not.toHaveTextContent('på nytt');
});

it('the tap on deliver is the first to hear that the round was changed: nothing is delivered, and the page says why', async () => {
  const teams = [{ name: 'Furu', ownerId: 'Even', playerIds: ['Even', 'Selma'] }];
  const teeOffAt = '2026-05-08T08:00:00.000Z';
  await open({ state: 'not_started', card: { ...card, teeOffAt, teams, holeGames: Array(18).fill(['foursomes']) } });
  cleanup();
  // No network the whole round. The page opens by itself at tee-off.
  await open('offline');
  fireEvent.click(within(screen.getAllByRole('listitem')[0]).getAllByRole('button')[1]!);
  for (let hole = 1; hole <= 18; hole++) fireEvent.click(screen.getAllByRole('button').at(-1)!);
  expect(screen.queryByText(/på nytt/)).toBeNull();

  answer = { state: 'active', card: { ...card, id: 'new', teams, holeGames: Array(18).fill(['singles']) } };
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Lever/ }));
  });
  expect(screen.getByRole('status')).toHaveTextContent('Før hull 1 på nytt');
  expect(screen.getByRole('alert')).toHaveTextContent('Kortet er ikke levert ennå');
});

it('one row per team where the team shares a ball, and says when it stops', async () => {
  const shared: LinkCard = {
    ...card,
    players: [player('Selma', false, false), player('Aksel', false, false), player('Even', true, true), player('Tuva', false, false)],
    teams: [
      { name: 'Furu', ownerId: 'Aksel', playerIds: ['Selma', 'Aksel'] },
      { name: 'Gran', ownerId: 'Even', playerIds: ['Even', 'Tuva'] },
    ],
    holeGames: Array.from({ length: 18 }, (_, i) => (i < 2 ? ['foursomes'] : ['bestBall'])),
  };
  await open({ state: 'active', card: shared });
  const rows = () => screen.getAllByRole('listitem');
  const note = () => screen.queryByTestId('foring-ball-note');
  const next = () => fireEvent.click(screen.getAllByRole('button').at(-1)!);

  expect(rows().map((row) => row.textContent)).toEqual([
    expect.stringMatching(/^Selma \/ Aksel.*Furu/),
    expect.stringMatching(/^Even \/ Tuva.*Gran/),
  ]);
  expect(note()).not.toBeNull();
  // One on the team has delivered, so nobody can change the team's strokes.
  within(rows()[1]!).getAllByRole('button').forEach((button) => expect(button).toBeDisabled());
  fireEvent.click(within(rows()[0]!).getAllByRole('button')[1]!);
  next();
  expect(note()).not.toBeNull();
  next();
  expect(rows()).toHaveLength(4);
  expect(note()).not.toBeNull();
  next();
  expect(note()).toBeNull();

  // Both on the team have the team's strokes in their sum.
  for (let hole = 4; hole <= 18; hole++) next();
  const sum = (name: string) => rows().find((row) => row.textContent!.startsWith(name))!.lastElementChild!.textContent;
  expect([sum('Selma'), sum('Aksel'), sum('Tuva')]).toEqual(['4', '4', '0']);
});

it.each([
  ['nobody has delivered: says the card is not in', false],
  ['another phone just delivered it: says nothing', true],
])('a delivery that did not go through, %s', async (_label, deliveredElsewhere) => {
  const strokes = Object.fromEntries(
    pars.map((par: number, i) => [i + 1, { strokes: par, at: '2027-05-08T10:00:00.000Z' }]),
  );
  const full = (delivered: boolean): LinkCard => ({ ...card, players: [{ ...player('Even', true, delivered), strokes }] });
  onDeliver = () => {
    answer = { state: 'active', card: full(deliveredElsewhere) };
    return new Response(JSON.stringify(answer), { status: 409 });
  };
  await open({ state: 'active', card: full(false) });
  const alert = screen.getByRole('alert');
  expect(alert).toBeEmptyDOMElement();
  await act(async () => {
    fireEvent.click(screen.getAllByRole('button')[0]!);
  });
  if (deliveredElsewhere) expect(alert).toBeEmptyDOMElement();
  else expect(alert).not.toBeEmptyDOMElement();
});

/** #3174: the number that lost is said beside where the strokes are, not instead of it. */
it.each<[string, Partial<StoredLink>, RegExp]>([
  ['one hole', { replaced: [{ playerId: 'Even', hole: 6 }] }, /^Alle slag er sendt\.Hull 6: En annen i gruppa har ført et nyere tall\. Det er det som gjelder\.$/],
  [
    'two players on hole 6 and one on 2, while a stroke is sent',
    { replaced: [{ playerId: 'Even', hole: 6 }, { playerId: 'Selma', hole: 6 }, { playerId: 'Even', hole: 2 }], waiting: [{ playerId: 'Even', hole: 7, strokes: 4, at: '2026-05-08T10:00:00.000Z' }] },
    /^Sender slag.*Hull 2 og 6: En annen i gruppa har ført nyere tall\. Det er de som gjelder\.$/,
  ],
  ['a refused stroke too', { replaced: [{ playerId: 'Even', hole: 6 }], notSaved: 1 }, /^1 slag ble ikke lagret.*Hull 6: En annen/],
  ['a card stored before this', {}, /^Alle slag er sendt\.$/],
])('a newer number from somebody else: %s', (_what, over, text) => {
  render(<SyncStatus stored={{ ...withLink(null, { state: 'active', card }), ...over }} lost={false} />);
  expect(screen.getByRole('status').textContent).toMatch(text);
});

it('the delivery says it too, when every stroke is sent', async () => {
  await open({ state: 'active', card });
  const key = Object.keys(window.localStorage)[0]!;
  const stored = JSON.parse(window.localStorage.getItem(key)!) as StoredLink;
  cleanup();
  window.localStorage.setItem(key, JSON.stringify({ ...stored, replaced: [{ playerId: 'Even', hole: 6 }] }));
  await open({ state: 'active', card });
  for (let hole = 1; hole <= 18; hole++) fireEvent.click(screen.getAllByRole('button').at(-1)!);
  expect(screen.getByRole('status')).toHaveTextContent('Hull 6: En annen i gruppa');
});
