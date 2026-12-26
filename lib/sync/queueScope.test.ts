import { describe, it, expect } from 'vitest';
import { REFUSED_TEE_SHOT_ERROR, REFUSED_WRITE_ERROR } from './classifyError';
import type { SyncQueueItem, TeeShotQueueItem } from './db';
import {
  belongsToGame,
  belongsToPlayer,
  canStillReachServer,
  isActiveForGame,
  isBlockingDelivery,
  isBlockingItem,
  isBlockingLock,
  lockScopeGameIds,
} from './queueScope';

/**
 * Type A (#1370): pure scoping rules for the Dexie sync queue. Every UI that
 * reports queue status reads the WHOLE queue, so the "does this item belong to
 * the round I'm looking at" decision lives here — once — and is asserted here
 * only. The consuming render tests must not re-assert these numbers.
 */

const GAME = '11111111-1111-4111-8111-111111111111';
const SIBLING = '22222222-2222-4222-8222-222222222222';
const STRANGER = '33333333-3333-4333-8333-333333333333';

function item(
  overrides: Partial<SyncQueueItem> & { scoreId: string },
): SyncQueueItem {
  return {
    id: overrides.scoreId,
    attemptCount: 0,
    lastError: null,
    createdAt: '2026-08-14T10:00:00.000Z',
    abandonedAt: null,
    ...overrides,
  };
}

describe('belongsToGame', () => {
  it('matcher elementer fra samme spill', () => {
    expect(belongsToGame(`${GAME}:u1:7`, GAME)).toBe(true);
  });

  it('matcher ikke elementer fra et annet spill', () => {
    expect(belongsToGame(`${STRANGER}:u1:7`, GAME)).toBe(false);
  });

  it('en gameId som er prefiks av en annen treffer ikke (kolon-delt nøkkel)', () => {
    // Uten kolonet i prefikset ville 'g1' matchet 'g11:u1:3' og omvendt.
    expect(belongsToGame('g11:u1:3', 'g1')).toBe(false);
    expect(belongsToGame('g1:u1:3', 'g11')).toBe(false);
    expect(belongsToGame('g1:u1:3', 'g1')).toBe(true);
  });

  it('en uparsbar scoreId tilhører ingen runde', () => {
    expect(belongsToGame('not-a-score-key', GAME)).toBe(false);
  });
});

describe('isActiveForGame', () => {
  it('aktivt element i denne runden teller', () => {
    expect(isActiveForGame(item({ scoreId: `${GAME}:u1:7` }), GAME)).toBe(true);
  });

  it('aktivt element fra en annen runde teller ikke', () => {
    expect(isActiveForGame(item({ scoreId: `${STRANGER}:u1:7` }), GAME)).toBe(
      false,
    );
  });

  it('karantenesatt element i denne runden er ikke aktivt', () => {
    expect(
      isActiveForGame(
        item({ scoreId: `${GAME}:u1:7`, abandonedAt: '2026-08-14T10:05:00Z' }),
        GAME,
      ),
    ).toBe(false);
  });

  it('element skrevet før abandonedAt-feltet fantes regnes som aktivt', () => {
    const legacy = item({ scoreId: `${GAME}:u1:7` });
    delete legacy.abandonedAt;
    expect(isActiveForGame(legacy, GAME)).toBe(true);
  });
});

describe('isBlockingItem', () => {
  // Leveringen fryser BÅDE denne runden og en evt. split-cup-søskenrunde
  // (#1466), så sperren må dekke begge — ellers slettes søskenets køede slag.
  const blocking = [GAME, SIBLING];

  it('eget ventende slag sperrer', () => {
    expect(isBlockingItem(item({ scoreId: `${GAME}:u1:7` }), blocking)).toBe(
      true,
    );
  });

  it('slag i split-cup-søskenrunden sperrer selv om gameId er en annen', () => {
    expect(isBlockingItem(item({ scoreId: `${SIBLING}:u1:7` }), blocking)).toBe(
      true,
    );
  });

  it('slag fra en urelatert runde sperrer ikke', () => {
    expect(isBlockingItem(item({ scoreId: `${STRANGER}:u1:7` }), blocking)).toBe(
      false,
    );
  });

  it('karantenesatt slag sperrer ikke — det drainer aldri', () => {
    expect(
      isBlockingItem(
        item({ scoreId: `${GAME}:u1:7`, abandonedAt: '2026-08-14T10:05:00Z' }),
        blocking,
      ),
    ).toBe(false);
  });

  it('tom liste over spill leveringen berører sperrer ikke', () => {
    expect(isBlockingItem(item({ scoreId: `${GAME}:u1:7` }), [])).toBe(false);
  });
});

// K11-2 (#3042): the gate in front of an action that locks cards. Only items
// that can still reach the server hold it back; a refusal never drains by
// waiting, and holding the lock back for it would hold it back for good.
const ME = 'u-me';
const MATE = 'u-mate';
const FAILED_TO_FETCH = 'TypeError: Failed to fetch';
const RLS_INSERT = 'new row violates row-level security policy for table "scores"';

function teeShot(overrides: Partial<TeeShotQueueItem> & { teeShotId: string }): TeeShotQueueItem {
  return {
    id: overrides.teeShotId,
    attemptCount: 0,
    lastError: null,
    createdAt: '2026-12-05T10:00:00.000Z',
    abandonedAt: null,
    ...overrides,
  };
}

describe('canStillReachServer (K11-2)', () => {
  it.each([
    ['no error yet', true, item({ scoreId: `${GAME}:${ME}:3` })],
    ['a network error', true, item({ scoreId: `${GAME}:${ME}:3`, lastError: FAILED_TO_FETCH })],
    ['quarantined', false, item({ scoreId: `${GAME}:${ME}:3`, abandonedAt: '2026-12-05T10:05:00Z' })],
    ['refused: the all-NULL row', false, item({ scoreId: `${GAME}:${MATE}:3`, lastError: REFUSED_WRITE_ERROR })],
    ['refused: RLS on the insert', false, item({ scoreId: `${GAME}:${MATE}:3`, lastError: RLS_INSERT })],
    ['refused tee shot', false, teeShot({ teeShotId: `${GAME}:1:3`, lastError: REFUSED_TEE_SHOT_ERROR })],
  ])('%s → %s', (_label, expected, queued) => {
    expect(canStillReachServer(queued)).toBe(expected);
  });
});

describe('isBlockingLock (K11-2)', () => {
  it.each([
    ['a stroke in the game', true, item({ scoreId: `${GAME}:${MATE}:3` })],
    ['a stroke in another game', false, item({ scoreId: `${STRANGER}:${MATE}:3` })],
    ['a refused stroke in the game', false, item({ scoreId: `${GAME}:${MATE}:3`, lastError: REFUSED_WRITE_ERROR })],
    ['a quarantined stroke in the game', false, item({ scoreId: `${GAME}:${MATE}:3`, abandonedAt: '2026-12-05T10:05:00Z' })],
    ['a tee shot in the game', true, teeShot({ teeShotId: `${GAME}:1:3` })],
  ])('%s → %s', (_label, expected, queued) => {
    expect(isBlockingLock(queued, [GAME, SIBLING])).toBe(expected);
  });

  it('no games: nothing blocks', () => {
    expect(isBlockingLock(item({ scoreId: `${GAME}:${ME}:3` }), [])).toBe(false);
  });
});

describe('belongsToPlayer (K11-2)', () => {
  // The key alone: reachability (quarantine, refusals) is isBlockingLock's rule,
  // and the gate applies it itself once a drain has finished.
  it.each([
    ['same game and player', true, item({ scoreId: `${GAME}:${ME}:3` })],
    ['another player', false, item({ scoreId: `${GAME}:${MATE}:3` })],
    ['another game', false, item({ scoreId: `${STRANGER}:${ME}:3` })],
    ['refused: still the player\'s', true, item({ scoreId: `${GAME}:${ME}:3`, lastError: REFUSED_WRITE_ERROR })],
    ['a tee shot in the game: the game rule', true, teeShot({ teeShotId: `${GAME}:1:3` })],
    ['a tee shot in another game', false, teeShot({ teeShotId: `${STRANGER}:1:3` })],
  ])('%s → %s', (_label, expected, queued) => {
    expect(belongsToPlayer(queued, [GAME], ME)).toBe(expected);
  });

  it('a player id that is a prefix of another does not match (colon-split key)', () => {
    expect(belongsToPlayer(item({ scoreId: `${GAME}:u-me2:3` }), [GAME], ME)).toBe(false);
  });
});

// K11-2: isBlockingItem keeps its rule. A refusal still blocks (only quarantine
// releases it); «Lever scorekort» uses it until a drain has finished after focus.
describe('isBlockingItem keeps counting refusals (K11-2)', () => {
  it('an item whose last error is a refusal still blocks', () => {
    expect(isBlockingItem(item({ scoreId: `${GAME}:${MATE}:3`, lastError: REFUSED_WRITE_ERROR }), [GAME])).toBe(true);
  });
});

// K11-3 (#3042): «Lever scorekort» after a drain since focus. The delivery
// locks my card and the cards in `alsoFor`, so a refusal there still holds it:
// the server takes a card with holes missing (#1793). A refusal on a card the
// delivery leaves open can never reach the server by waiting.
describe('isBlockingDelivery (K11-3)', () => {
  const OTHER = 'u-other';
  it.each([
    ['a refused stroke for another player', false, item({ scoreId: `${GAME}:${OTHER}:18`, lastError: REFUSED_WRITE_ERROR })],
    ['an RLS refusal for another player', false, item({ scoreId: `${GAME}:${OTHER}:18`, lastError: RLS_INSERT })],
    ['a refused stroke on my card', true, item({ scoreId: `${GAME}:${ME}:18`, lastError: REFUSED_WRITE_ERROR })],
    ["a refused stroke on a mate's card in alsoFor", true, item({ scoreId: `${GAME}:${MATE}:18`, lastError: REFUSED_WRITE_ERROR })],
    ['a refused stroke for another player in the frozen sibling', false, item({ scoreId: `${SIBLING}:${OTHER}:3`, lastError: REFUSED_WRITE_ERROR })],
    ['a refused stroke on my card in the frozen sibling', true, item({ scoreId: `${SIBLING}:${ME}:3`, lastError: REFUSED_WRITE_ERROR })],
    ['a refused tee shot', true, teeShot({ teeShotId: `${GAME}:1:18`, lastError: REFUSED_TEE_SHOT_ERROR })],
    ['a stroke with a network error for another player', true, item({ scoreId: `${GAME}:${OTHER}:18`, lastError: FAILED_TO_FETCH })],
    ['a stroke not yet tried for another player', true, item({ scoreId: `${GAME}:${OTHER}:18` })],
    ['a quarantined stroke on my card', false, item({ scoreId: `${GAME}:${ME}:18`, abandonedAt: '2026-12-05T10:05:00Z' })],
    ['a stroke on my card in another game', false, item({ scoreId: `${STRANGER}:${ME}:18` })],
  ])('%s → %s', (_label, expected, queued) => {
    expect(isBlockingDelivery(queued, [GAME, SIBLING], [ME, MATE])).toBe(expected);
  });

  it.each([
    [1, true],
    [11, false],
  ])('a shared hole on a teammate\'s row blocks alone (#3174): refused on hole %i → %s', (hole, expected) => {
    const queued = item({ scoreId: `${GAME}:${OTHER}:${hole}`, lastError: REFUSED_WRITE_ERROR });
    expect(isBlockingDelivery(queued, [GAME], [ME, `${OTHER}:1`])).toBe(expected);
  });
});

describe('lockScopeGameIds (K11-2b, #3042)', () => {
  it.each([
    ['a game of its own', { id: 'g1', source_game_id: null }, ['g1']],
    ['a derived cup match: its strokes live under the host', { id: 'd1', source_game_id: 'h1' }, ['d1', 'h1']],
  ])('%s', (_label, game, expected) => {
    expect(lockScopeGameIds(game)).toEqual(expected);
  });
});
