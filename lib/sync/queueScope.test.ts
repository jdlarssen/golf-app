import { describe, it, expect } from 'vitest';
import { REFUSED_TEE_SHOT_ERROR, REFUSED_WRITE_ERROR } from './classifyError';
import type { SyncQueueItem, TeeShotQueueItem } from './db';
import {
  belongsToGame,
  belongsToPlayer,
  canStillReachServer,
  isActiveForGame,
  isBlockingForPlayer,
  isBlockingItem,
  isBlockingLock,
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

describe('isBlockingForPlayer (K11-2)', () => {
  it.each([
    ['same game and player', true, item({ scoreId: `${GAME}:${ME}:3` })],
    ['another player', false, item({ scoreId: `${GAME}:${MATE}:3` })],
    ['another game', false, item({ scoreId: `${STRANGER}:${ME}:3` })],
    ['quarantined', false, item({ scoreId: `${GAME}:${ME}:3`, abandonedAt: '2026-12-05T10:05:00Z' })],
    ['refused', false, item({ scoreId: `${GAME}:${ME}:3`, lastError: REFUSED_WRITE_ERROR })],
    ['a tee shot in the game: the game rule', true, teeShot({ teeShotId: `${GAME}:1:3` })],
    ['a tee shot in another game', false, teeShot({ teeShotId: `${STRANGER}:1:3` })],
  ])('%s → %s', (_label, expected, queued) => {
    expect(isBlockingForPlayer(queued, [GAME], ME)).toBe(expected);
  });

  it('belongsToPlayer: the key alone, whatever the item\'s last error', () => {
    const refused = item({ scoreId: `${GAME}:${ME}:3`, lastError: REFUSED_WRITE_ERROR });
    expect(belongsToPlayer(refused, [GAME], ME)).toBe(true);
    expect(belongsToPlayer(refused, [GAME], MATE)).toBe(false);
    expect(belongsToPlayer(teeShot({ teeShotId: `${GAME}:1:3` }), [GAME], ME)).toBe(true);
    expect(belongsToPlayer(teeShot({ teeShotId: `${STRANGER}:1:3` }), [GAME], ME)).toBe(false);
  });

  it('a player id that is a prefix of another does not match (colon-split key)', () => {
    expect(isBlockingForPlayer(item({ scoreId: `${GAME}:u-me2:3` }), [GAME], ME)).toBe(false);
  });
});
