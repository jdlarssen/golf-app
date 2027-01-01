// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';
import { segmentCards, undeliveredFrontNineCards } from './segmentCards';

// Type A (#3174): the undelivered cards for holes 1–9 on a split cup day. The
// delivery page, the round page and the reminders ask here before they treat
// holes 10–18 as the whole round. A failed read must throw, never read as
// «nothing played» or «nothing left».

const TEE = '2027-01-02T09:00:00.000Z';
const AT = '2027-01-02T12:00:00.000Z';
const back9 = { hole_from: 10, hole_to: 18, tournament_id: 'cup-1', scheduled_tee_off_at: TEE, created_at: null };

const host = (id: string, overrides: object = {}) => ({
  id, game_mode: 'greensome_matchplay', mode_config: {}, status: 'active', tournament_id: 'cup-1',
  scheduled_tee_off_at: TEE, created_at: null, is_round_card: false, game_players: [], ...overrides,
});
const member = (game_id: string, user_id: string, overrides: object = {}) => ({
  game_id, user_id, team_number: 1, submitted_at: null, withdrawn_at: null, ...overrides,
});
const strokes = (game_id: string, user_id: string, holes: number[]) =>
  holes.map((hole_number) => ({ game_id, user_id, hole_number, updated_at: AT, client_updated_at: AT }));

let db: Record<'games' | 'game_players' | 'scores', QueryResponse>;
const fake = createAdminClientMock({
  respond: (op: QueryOp) => {
    const answer = db[op.table as keyof typeof db];
    if (!answer) throw new Error(`uventet spørring: ${op.kind} ${op.table}`);
    return answer;
  },
});
const admin = fake.client as unknown as Parameters<typeof undeliveredFrontNineCards>[0];
const HOST = [{ id: 'front', game_mode: 'greensome_matchplay' as const }];

beforeEach(() => {
  fake.reset();
  db = {
    games: { data: [host('front')] },
    game_players: { data: [member('front', 'a-kari'), member('front', 'b-ola')] },
    scores: { data: strokes('front', 'a-kari', [1, 2, 3]) },
  };
});

describe('segmentCards', () => {
  it('a card shared by the team counts for both players on it', async () => {
    const cards = await segmentCards(admin, HOST);
    const card = { filled: new Map([1, 2, 3].map((hole) => [hole, Date.parse(AT)])), newestAt: Date.parse(AT) };
    expect(cards).toEqual(new Map([['a-kari', card], ['b-ola', card]]));
  });

  it('leaves out a delivered card and a withdrawn player', async () => {
    db.game_players = { data: [
      member('front', 'a-kari', { submitted_at: AT }),
      member('front', 'b-ola', { withdrawn_at: AT }),
      member('front', 'c-eli', { team_number: 2 }),
    ] };
    expect([...(await segmentCards(admin, HOST)).keys()]).toEqual(['c-eli']);
  });

  it('a player in two games with holes 1–9 has no card, like the link between the games', async () => {
    db.game_players = { data: [member('front', 'a-kari'), member('front-2', 'a-kari'), member('front-2', 'c-eli')] };
    const cards = await segmentCards(admin, [...HOST, { id: 'front-2', game_mode: 'greensome_matchplay' }]);
    expect([...cards.keys()]).toEqual(['c-eli']);
  });

  it.each(['game_players', 'scores'] as const)('a failed read of %s throws', async (table) => {
    db[table] = { error: { message: 'connection reset' } };
    await expect(segmentCards(admin, HOST)).rejects.toThrow('connection reset');
  });
});

describe('undeliveredFrontNineCards', () => {
  it('reads nothing for a game that is not holes 10–18 of a cup', async () => {
    await expect(undeliveredFrontNineCards(admin, { ...back9, hole_from: 1 })).resolves.toBeUndefined();
    await expect(undeliveredFrontNineCards(admin, { ...back9, tournament_id: null })).resolves.toBeUndefined();
    expect(fake.ops).toEqual([]);
  });

  it('asks for the games on the same day, and not one a withdrawal has decided', async () => {
    db.games = { data: [
      host('front'),
      host('next-day', { scheduled_tee_off_at: '2027-01-03T09:00:00.000Z' }),
      host('decided', { status: 'scheduled', game_mode: 'best_ball', game_players: [
        { user_id: 'x', team_number: 1, withdrawn_at: null }, { user_id: 'y', team_number: 2, withdrawn_at: TEE },
      ] }),
    ] };
    await undeliveredFrontNineCards(admin, back9);
    const ids = fake.ops.find((op) => op.table === 'game_players')?.filters.find((f) => f.column === 'game_id')?.value;
    expect(ids).toEqual(['front']);
  });

  // Nobody can enter a stroke there, so there is nothing to wait for.
  it.each(['finished', 'scheduled'])('leaves out a game that is %s', async (status) => {
    db.games = { data: [host('front', { status })] };
    await expect(undeliveredFrontNineCards(admin, back9)).resolves.toBeUndefined();
  });

  it('a failed read of the games throws', async () => {
    db.games = { error: { message: 'connection reset' } };
    await expect(undeliveredFrontNineCards(admin, back9)).rejects.toThrow('connection reset');
  });
});
