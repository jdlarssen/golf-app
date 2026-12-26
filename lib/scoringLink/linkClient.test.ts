import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { redoHoles } from './cardProgress';
import { createLinkClient } from './linkClient';
import { replacedStrokes, strokeOn, writeStoredLink } from './storedLink';
import type { LinkState, StrokeEntry } from './types';

/**
 * Type A (#3174, criterion 13): the page's sync against a server that comes and
 * goes. The server here answers as `save_scoring_link_strokes` does for an open
 * round; the refusals are tested in `storedLink.test.ts` and in the database.
 */

const KEY = 'k'.repeat(27);
const TEE_OFF = '2026-05-08T08:00:00.000Z';

let online = true;
let state: LinkState['state'] = 'active';
let saved = new Map<string, StrokeEntry>();
let locked = false;
/** Holes somebody emptied on another phone, later than any stroke here. */
let emptied: number[] = [];
/** Holds back the next answer with the card, as a slow network does. */
let slow: Promise<void> | null = null;
/** The round the organiser saved last. With `teamBall`, hole 1 is one ball for Even and Selma. */
let round = { id: 'card-1', teamBall: false };
/** What somebody else entered later on every hole that is sent. */
let newer: number | null = null;
let calls: { path: string; authorization: string | null; ok: boolean }[] = [];

function link(): LinkState {
  if (state === 'link_off' || state === 'finished') return { state };
  const strokes = Object.fromEntries(
    [...saved.values()].map((entry) => [entry.hole, { strokes: entry.strokes, at: entry.at }]),
  );
  return {
    state,
    card: {
      id: round.id,
      cupName: 'Vårcupen',
      group: null,
      teeOffAt: TEE_OFF,
      timezone: 'Europe/Oslo',
      strokeIndexes: Array(18).fill(1),
      players: [
        { id: 'even', name: 'Even', isGuest: true, delivered: false, pars: Array(18).fill(4), strokes },
        { id: 'selma', name: 'Selma', isGuest: false, delivered: true, pars: Array(18).fill(4), strokes: {} },
      ],
      teams: [{ name: 'Furu', ownerId: 'even', playerIds: ['even', 'selma'] }],
      holeGames: Array.from({ length: 18 }, (_, i) => [round.teamBall && i === 0 ? 'foursomes' : 'singles']),
    },
  };
}

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

const server = vi.fn((path: string, init: RequestInit) => {
  calls.push({ path, authorization: new Headers(init.headers).get('authorization'), ok: online });
  if (!online) return Promise.reject(new TypeError('Failed to fetch'));
  if (state === 'link_off') return json(link(), 404);
  if (path === '/api/foring') return slow ? slow.then(() => json(link())) : json(link());
  const body = JSON.parse(String(init.body)) as { strokes?: StrokeEntry[]; playerIds?: string[] };
  if (path === '/api/foring/lever') return json({ delivered: body.playerIds, link: link() });
  const outcomes = body.strokes!.map((entry) => {
    if (locked) return { playerId: entry.playerId, hole: entry.hole, outcome: 'locked' };
    if (newer !== null) {
      saved.set(`${entry.playerId}:${entry.hole}`, { ...entry, strokes: newer, at: new Date(Date.parse(entry.at) + 1000).toISOString() });
      return { playerId: entry.playerId, hole: entry.hole, outcome: 'newer_exists' };
    }
    if (emptied.includes(entry.hole)) return { playerId: entry.playerId, hole: entry.hole, outcome: 'newer_exists' };
    saved.set(`${entry.playerId}:${entry.hole}`, entry);
    return { playerId: entry.playerId, hole: entry.hole, outcome: 'saved' };
  });
  return json({ outcomes, link: link() });
});

beforeEach(() => {
  online = true;
  newer = null;
  locked = false;
  emptied = [];
  slow = null;
  round = { id: 'card-1', teamBall: false };
  state = 'active';
  saved = new Map();
  calls = [];
  window.localStorage.clear();
  vi.stubGlobal('fetch', server);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the scoring link without network', () => {
  it('strokes entered offline arrive after a reload, when the network is back', async () => {
    const before = createLinkClient(KEY);
    await before.sync();
    online = false;
    before.enter('even', 1, 5);
    before.enter('even', 2, 4);
    await before.sync();
    expect(before.getSnapshot()).toMatchObject({ contact: 'lost', open: true });
    expect(before.getSnapshot().stored!.waiting).toHaveLength(2);
    expect(saved.size).toBe(0);

    // The page is loaded again: nothing but localStorage is left.
    online = true;
    const after = createLinkClient(KEY);
    expect(after.getSnapshot().stored!.waiting).toHaveLength(2);
    await after.sync();

    expect(after.getSnapshot().contact).toBe('ok');
    expect(after.getSnapshot().stored!.waiting).toEqual([]);
    expect([...saved.values()].map((entry) => entry.strokes)).toEqual([5, 4]);
  });

  it('opens by itself at tee-off without network, and waits for the server with network', async () => {
    vi.useFakeTimers({ now: Date.parse(TEE_OFF) - 60_000 });
    state = 'not_started';
    const client = createLinkClient(KEY);
    await client.sync();
    online = false;
    await client.sync();
    expect(client.getSnapshot().open).toBe(false);

    vi.setSystemTime(Date.parse(TEE_OFF) + 60_000);
    await client.sync();
    expect(client.getSnapshot().open).toBe(true);
    client.enter('even', 1, 5);

    online = true;
    await client.sync();
    expect(client.getSnapshot().open).toBe(false);
    expect(client.getSnapshot().stored!.waiting).toHaveLength(1);

    state = 'active';
    await client.sync();
    expect(client.getSnapshot().stored!.waiting).toEqual([]);
    expect(saved.size).toBe(1);
  });

  it('works when the phone refuses localStorage', async () => {
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const client = createLinkClient(KEY);
    await client.sync();
    client.enter('even', 1, 5);
    await client.sync();
    expect(saved.size).toBe(1);
    refuse.mockRestore();
  });
});

describe('when the phone runs out of room during the round', () => {
  const full = () =>
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

  it('keeps and sends the strokes that could not be stored', async () => {
    const client = createLinkClient(KEY);
    await client.sync();
    const refuse = full();
    client.enter('even', 1, 5);
    client.enter('even', 2, 4);
    client.showHole(3);
    expect(client.getSnapshot()).toMatchObject({ onlyInMemory: true, stored: { hole: 3, waiting: [{ hole: 1 }, { hole: 2 }] } });
    await client.sync();
    refuse.mockRestore();
    expect([...saved.values()].map((entry) => entry.strokes)).toEqual([5, 4]);
    expect(client.getSnapshot().stored!.waiting).toEqual([]);

    // Room again: the phone's copy is the newest one from the next change on.
    client.enter('even', 3, 6);
    expect(client.getSnapshot().onlyInMemory).toBe(false);
    expect(createLinkClient(KEY).getSnapshot().stored!.waiting).toMatchObject([{ hole: 3 }]);
  });

  it('leaves the strokes under an old link until the new one has kept them', async () => {
    const old = createLinkClient('o'.repeat(27));
    await old.sync();
    online = false;
    old.enter('even', 1, 5);
    online = true;
    const refuse = full();
    await createLinkClient(KEY).sync();
    refuse.mockRestore();
    expect(createLinkClient('o'.repeat(27)).getSnapshot().stored!.waiting).toHaveLength(1);
  });

  it('keeps what another tab on the same link stored meanwhile', async () => {
    const [one, two] = [createLinkClient(KEY), createLinkClient(KEY)];
    await one.sync();
    await two.sync();
    online = false;
    const refuse = full();
    one.enter('even', 1, 5);
    refuse.mockRestore();
    two.enter('even', 2, 4);
    one.enter('even', 3, 6);

    online = true;
    await two.sync();
    await one.sync();
    expect([...saved.keys()].sort()).toEqual(['even:1', 'even:2', 'even:3']);
    // Room again: what one tab has sent, the other does not send once more.
    expect(calls.filter((call) => call.path.endsWith('/slag') && call.ok)).toHaveLength(1);
  });

  it('does not bring back an old stroke that the server has answered', async () => {
    const old = createLinkClient('o'.repeat(27));
    await old.sync();
    online = false;
    old.enter('even', 1, 5);
    online = true;
    const refuse = full();
    const client = createLinkClient(KEY);
    await client.sync();
    client.enter('even', 1, 6);
    await client.sync();
    const sends = calls.length;
    await client.sync();
    await client.sync();
    refuse.mockRestore();

    expect(client.getSnapshot().stored).toMatchObject({ waiting: [], notSaved: 0 });
    expect(calls.slice(sends).map((call) => call.path)).toEqual(['/api/foring', '/api/foring']);
    expect(saved.get('even:1')!.strokes).toBe(6);
  });

  it('counts a refused stroke once', async () => {
    const client = createLinkClient(KEY);
    await client.sync();
    online = false;
    client.enter('even', 1, 5);
    online = true;
    locked = true;
    const refuse = full();
    await client.sync();
    await client.sync();
    await client.sync();
    refuse.mockRestore();
    expect(client.getSnapshot().stored).toMatchObject({ waiting: [], notSaved: 1 });
  });
});

describe('when the answer takes time to come down', () => {
  /** Answers at once, but the body of the first `/slag` answer waits for `arrive`. */
  function holdBody() {
    let arrive = () => {};
    let held = false;
    server.mockImplementationOnce((path, init) => {
      const { strokes } = JSON.parse(String(init.body)) as { strokes: StrokeEntry[] };
      strokes.forEach((entry) => saved.set(`${entry.playerId}:${entry.hole}`, entry));
      const outcomes = strokes.map(({ playerId, hole }) => ({ playerId, hole, outcome: 'saved' }));
      const text = JSON.stringify({ outcomes, link: link() });
      calls.push({ path, authorization: null, ok: true });
      // As a real answer: the call's signal also ends a body on its way down.
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          arrive = () => {
            stream.enqueue(new TextEncoder().encode(text));
            stream.close();
          };
          init.signal?.addEventListener('abort', () => stream.error(new DOMException('Aborted', 'AbortError')));
        },
        pull() {
          held = true;
        },
      });
      return Promise.resolve(new Response(body, { status: 200 }));
    });
    return { arrive: () => arrive(), isHeld: () => held };
  }

  it('keeps a stroke and a hole change made while the answer is on its way', async () => {
    const client = createLinkClient(KEY);
    await client.sync();
    client.enter('even', 6, 5);
    const answer = holdBody();
    const sent = client.sync();
    await vi.waitFor(() => expect(answer.isHeld()).toBe(true));

    // The next number, entered before the first one is confirmed.
    online = false;
    client.enter('even', 7, 4);
    client.showHole(8);
    answer.arrive();
    await sent;

    expect(client.getSnapshot().stored).toMatchObject({
      hole: 8,
      waiting: [{ playerId: 'even', hole: 7, strokes: 4 }],
    });

    online = true;
    await client.sync();
    expect([...saved.values()].map((entry) => [entry.hole, entry.strokes])).toEqual([[6, 5], [7, 4]]);
  });

  it('gives up on an answer that stops halfway, and sends the strokes next time', async () => {
    const client = createLinkClient(KEY);
    await client.sync();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    client.enter('even', 6, 5);
    holdBody();
    const sent = client.sync();
    await vi.advanceTimersByTimeAsync(15_000);
    await sent;
    expect(client.getSnapshot().contact).toBe('lost');
    expect(client.getSnapshot().stored!.waiting).toHaveLength(1);

    saved.clear();
    await client.sync();
    expect(client.getSnapshot().contact).toBe('ok');
    expect(client.getSnapshot().stored!.waiting).toEqual([]);
    expect(saved.size).toBe(1);
  });
});

describe('the end of a link', () => {
  it('keeps the strokes that were not sent when the link is turned off', async () => {
    const client = createLinkClient(KEY);
    await client.sync();
    client.enter('even', 1, 5);
    state = 'link_off';
    await client.sync();
    expect(client.getSnapshot()).toMatchObject({
      contact: 'ok',
      open: false,
      stored: { link: { state: 'link_off' } },
    });
    expect(client.getSnapshot().stored!.waiting).toHaveLength(1);
  });

  it('does not deliver while strokes wait', async () => {
    const client = createLinkClient(KEY);
    await client.sync();
    online = false;
    client.enter('even', 1, 5);
    expect(await client.deliver(['even'])).toBe('failed');
    expect(calls.some((call) => call.path === '/api/foring/lever')).toBe(false);

    online = true;
    expect(await client.deliver(['even'])).toBe('delivered');
    expect(saved.size).toBe(1);
  });

  it('does not deliver in the tap where a stroke was refused, but in the next', async () => {
    const client = createLinkClient(KEY);
    await client.sync();
    locked = true;
    client.enter('even', 1, 5);
    expect(await client.deliver(['even'])).toBe('refused');
    expect(client.getSnapshot().stored).toMatchObject({ waiting: [], notSaved: 1 });
    expect(calls.some((call) => call.path === '/api/foring/lever')).toBe(false);
    expect(await client.deliver(['even'])).toBe('delivered');
  });

  it('does not deliver when somebody else changed a number after it was shown, and delivers on the next tap', async () => {
    const client = createLinkClient(KEY);
    await client.sync();
    client.enter('even', 6, 5);
    await client.sync();
    saved.set('even:6', { playerId: 'even', hole: 6, strokes: 6, at: new Date(Date.now() + 1000).toISOString() });

    expect(await client.deliver(['even'])).toBe('refused');
    expect(calls.some((call) => call.path === '/api/foring/lever')).toBe(false);
    expect(strokeOn(client.getSnapshot().stored!, 'even', 6)!.strokes).toBe(6);
    expect(await client.deliver(['even'])).toBe('delivered');
  });

  it.each([
    ['their own ball', false, 'even'],
    ['a ball the team shares: the number is on the other player', true, 'selma'],
  ])('does not deliver when the hole was emptied on another phone: %s', async (_name, teamBall, playerId) => {
    round = { id: 'card-1', teamBall };
    const client = createLinkClient(KEY);
    await client.sync();
    client.enter('even', 1, 5);
    emptied = [1];

    expect(await client.deliver([playerId])).toBe('refused');
    expect(calls.some((call) => call.path === '/api/foring/lever')).toBe(false);
    expect(replacedStrokes(client.getSnapshot().stored!)).toMatchObject([{ hole: 1, strokes: 5, now: null }]);
    expect(await client.deliver([playerId])).toBe('delivered');
  });

  it('does not deliver when the same tap is the first to hear that the round was changed', async () => {
    // Opened the evening before. A round that has started cannot be saved again.
    state = 'not_started';
    round = { id: 'card-1', teamBall: true };
    const client = createLinkClient(KEY);
    await client.sync();
    online = false;
    client.enter('even', 1, 5);
    client.enter('even', 2, 4);
    await client.sync();

    // Saved again while the phone was away: everyone plays their own ball on hole 1.
    online = true;
    state = 'active';
    round = { id: 'card-2', teamBall: false };
    expect(await client.deliver(['even'])).toBe('refused');
    expect(calls.some((call) => call.path === '/api/foring/lever')).toBe(false);
    expect([...saved.values()].map((entry) => entry.hole)).toEqual([2]);
    expect(redoHoles(client.getSnapshot().stored!)).toEqual([1]);

    // The page has said it. The next tap is a yes to the card as it stands.
    expect(await client.deliver(['even'])).toBe('delivered');
  });

  it('does not deliver either when the hole was one to enter again from before', async () => {
    state = 'not_started';
    const client = createLinkClient(KEY);
    await client.sync();
    online = false;
    client.enter('even', 1, 5);
    client.enter('even', 2, 4);
    // Selma lacks a number on hole 1 after an earlier change, so the page names it already.
    writeStoredLink(window.localStorage, KEY, { ...client.getSnapshot().stored!, redo: [1] });
    await client.sync();

    online = true;
    state = 'active';
    round = { id: 'card-2', teamBall: true };
    expect(await client.deliver(['even'])).toBe('refused');
    expect(calls.some((call) => call.path === '/api/foring/lever')).toBe(false);
  });

  // The page showed 5 when the button was pressed, and the card would lock on 6.
  it.each([
    ['a different number: the next tap delivers', 6, ['refused', 'delivered']],
    ['the same number: nothing to look over', 5, ['delivered']],
  ])('a newer number took over in the tap that delivers, %s', async (_what, theirs, answers) => {
    const client = createLinkClient(KEY);
    await client.sync();
    newer = theirs;
    client.enter('even', 6, 5);
    for (const answer of answers) {
      expect(calls.some((call) => call.path === '/api/foring/lever')).toBe(false);
      expect(await client.deliver(['even'])).toBe(answer);
    }
    expect(calls.filter((call) => call.path === '/api/foring/lever')).toHaveLength(1);
  });

  // Two syncs close together: the first has the newer number, and the page waits for the second.
  it('a newer number took over before the tap, but the page has not shown it yet', async () => {
    const client = createLinkClient(KEY);
    await client.sync();
    newer = 6;
    client.enter('even', 6, 5);
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      if (path === '/api/foring') await held;
      return server(path, init);
    });
    void client.sync();
    void client.sync();
    await vi.waitFor(() => expect(saved.size).toBe(1));
    await new Promise((resolve) => setTimeout(resolve));
    expect(client.getSnapshot().stored!.waiting).toHaveLength(1);

    const tapped = client.deliver(['even']);
    answer();
    expect(await tapped).toBe('refused');
    expect(client.getSnapshot().stored).toMatchObject({ waiting: [], replaced: [{ hole: 6 }] });
    expect(await client.deliver(['even'])).toBe('delivered');
  });
});

it('sends the key in the header and never in the address', async () => {
  const client = createLinkClient(KEY);
  await client.sync();
  client.enter('even', 1, 5);
  await client.deliver(['even']);
  expect(new Set(calls.map((call) => call.authorization))).toEqual(new Set([`Bearer ${KEY}`]));
  expect(calls.filter((call) => call.path.includes(KEY))).toEqual([]);
});

it('shows a refused stroke at once, also when another round of the sync waits', async () => {
  const client = createLinkClient(KEY);
  await client.sync();
  client.enter('even', 1, 5);
  locked = true;
  let release = () => {};
  slow = new Promise((resolve) => (release = resolve));
  const syncing = client.sync();
  void client.sync();
  await vi.waitFor(() => expect(calls.at(-1)!.path).toBe('/api/foring'));
  await vi.waitFor(() => expect(client.getSnapshot().stored).toMatchObject({ notSaved: 1 }));
  release();
  await syncing;
});
