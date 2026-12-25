import { describe, expect, it } from 'vitest';
import { createAdminClientMock, type QueryOp } from '@/lib/supabase/testing/adminClientMock';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import { ROUND_BUNDLE_CODES, bundleLock, cupTimeLock, inBundle, matchIdsOn, openRoundOf, waitsForItsRound } from './roundBundle';

// #3174: a cup group's scorecard and the matches that read its strokes change
// together. Every refusal says where the change is made instead.
describe('a round and the matches that read it', () => {
  it.each([
    [{ is_round_card: true, source_game_id: null }, 'round_card_locked'],
    [{ is_round_card: false, source_game_id: 'card-1' }, 'derived_match_locked'],
    [{ is_round_card: false, source_game_id: null }, null],
    [{}, null],
  ])('%o → %s', (game, code) => {
    expect(bundleLock(game)).toBe(code);
  });

  it.each(ROUND_BUNDLE_CODES)('%s has a sentence in both languages', (code) => {
    for (const messages of [no, en]) expect(messages.admin.game.errors[code].length).toBeGreaterThan(40);
  });

  it('a match on a group\'s scorecard is changed in the app, and the refusal says so', () => {
    expect(no.admin.game.errors.derived_match_locked).toMatch(/scorekortet til en gruppe.*appen/);
    expect(en.admin.game.errors.derived_match_locked).toMatch(/scorecard of a group.*the app/);
  });

  it('the sentences name the button that moves the round', () => {
    for (const messages of [no, en]) {
      const { errors, cta } = messages.admin.game;
      const button = messages.game.home.moveGameLink;
      expect(errors.round_card_locked).toContain(button);
      expect(errors.derived_match_locked).toContain(button);
      expect(errors.bundle_host_locked).toContain(button);
      expect(cta.scheduledMoveButton).toBe(button);
    }
  });
});

describe('what a game is to its round', () => {
  type Row = { id: string; status?: string; source_game_id?: string | null };
  /** Answers as the table would: by id, or the games that read `source_game_id`. */
  function games(rows: Row[], error: { message: string } | null = null) {
    const fake = createAdminClientMock({
      tokens: {},
      respond: (op: QueryOp) => {
        const [filter] = op.filters;
        const hits = rows.filter((r) => r[filter.column as keyof Row] === filter.value);
        return { data: op.single ? (hits[0] ?? null) : hits, error };
      },
    });
    return { client: fake.client as never, ops: fake.ops };
  }
  const HOST = { id: 'front-9' };
  const BACK = { id: 'back-9', source_game_id: 'front-9' };

  it('the matches on a round are the games that read its strokes', async () => {
    expect(await matchIdsOn(games([HOST, BACK, { id: 'x', source_game_id: 'other' }]).client, 'front-9')).toEqual(['back-9']);
    await expect(matchIdsOn(games([], { message: 'timeout' }).client, 'front-9')).rejects.toMatchObject({ message: 'timeout' });
  });

  it.each([
    ['a group\'s scorecard', { is_round_card: true, tournament_id: 'cup' }, [], true, 0],
    ['a match on another round', { source_game_id: 'front-9', tournament_id: 'cup' }, [], true, 0],
    ['the round others read', { tournament_id: 'cup' }, [HOST, BACK], true, 1],
    ['an ordinary cup match', { tournament_id: 'cup' }, [HOST], false, 1],
    ['a round outside a cup', { tournament_id: null }, [HOST], false, 0],
  ])('%s: part of a bundle or not', async (_what, game, rows, expected, reads) => {
    const db = games(rows);
    expect(await inBundle(db.client, 'front-9', game)).toBe(expected);
    expect(db.ops).toHaveLength(reads);
  });

  it.each([
    ['draft', 'card_time_in_setup'],
    ['active', null],
    ['finished', 'finished_cup_time'],
  ])('in a cup that is %s the time of a round is locked by: %s', (status, code) => {
    expect(cupTimeLock({ tournaments: { status } })).toBe(code);
    expect(cupTimeLock({ tournaments: null })).toBeNull();
  });

  it.each([
    ['draft', true, true],
    ['scheduled', true, true],
    ['active', false, true],
    ['finished', false, false],
  ])('a match whose round is %s: waits to start %s, ends with it %s', async (status, waits, ends) => {
    const db = games([{ ...HOST, status }, BACK]);
    expect(await waitsForItsRound(db.client, 'back-9')).toBe(waits);
    expect(await waitsForItsRound(db.client, 'front-9')).toBe(false);
    expect(await openRoundOf(db.client, { source_game_id: 'front-9' })).toBe(ends ? 'front-9' : null);
    expect(await openRoundOf(db.client, { source_game_id: null })).toBeNull();
  });

  it('a failed read of the round is an error, not «no round»', async () => {
    await expect(openRoundOf(games([], { message: 'timeout' }).client, { source_game_id: 'front-9' })).rejects.toMatchObject({ message: 'timeout' });
  });
});
