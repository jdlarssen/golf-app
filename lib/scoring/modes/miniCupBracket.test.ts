import { describe, expect, it } from 'vitest';
import {
  buildKnockoutBallConfig,
  buildMiniCupConfig,
  MINI_CUP_TIE_RULES,
  type MiniCupAward,
  type MiniCupMatchId,
} from '@/lib/games/miniCup';
import type { KnockoutBracket } from '@/lib/knockout/setup';
import { computeMiniCup, miniCupFinal, type MiniCupResult } from './miniCup';
import type { ScoringHole, ScoringHoleScore, ScoringPlayer } from './types';

// A ball in a knockout for eight or sixteen (#3199): two matches over 18 holes,
// and a match the organiser decided.

const HOLES: ScoringHole[] = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
const FOUR: ScoringPlayer[] = ['anna', 'bo', 'cato', 'dina'].map((userId, i) => ({
  userId,
  teamNumber: i + 1,
  flightNumber: 1,
  courseHandicap: 0,
}));
const ROUND_1: KnockoutBracket = { size: 8, round: 1, ball: 1 };
const LAST_ROUND: KnockoutBracket = { size: 8, round: 2, ball: 1 };

/** Four on every hole, except on those named: `{ 7: 3 }` is a three on hole 7, `null` an empty hole. */
type Card = Partial<Record<number, number | null>>;
function scores(cards: Record<string, Card>, through = 18): ScoringHoleScore[] {
  return FOUR.flatMap(({ userId }) =>
    HOLES.slice(0, through).map(({ number }) => {
      const gross = cards[userId]?.[number];
      return { userId, holeNumber: number, gross: gross === undefined ? 4 : gross };
    }),
  );
}
const play = (config: unknown, cards: Record<string, Card> = {}, players = FOUR, through = 18) =>
  computeMiniCup(config, { players, holes: HOLES, scores: scores(cards, through) });
const matchOf = (result: MiniCupResult, id: MiniCupMatchId) => result.matches.find((m) => m.id === id)!;
const places = (result: MiniCupResult) => result.players.map((p) => [p.userId, p.rank]);

describe('two matches over 18 holes', () => {
  const setup = buildKnockoutBallConfig({ bracket: LAST_ROUND });

  it('gives places 1–4, also when a match is over before hole 18', () => {
    // Bo wins holes 1–4 and 10: five up with three to play is 5&3 after hole 15.
    const result = play(setup, {
      bo: { 1: 3, 2: 3, 3: 3, 10: 3, 15: 3 },
      dina: { 18: 3 },
    });
    expect(result.matches.map((m) => m.id)).toEqual(['final', 'bronze']);
    expect(matchOf(result, 'final').match?.result).toMatchObject({ formatted: '5&3', decidedAtHole: 15 });
    expect(matchOf(result, 'bronze').match?.result).toMatchObject({ formatted: '1up' });
    expect(places(result)).toEqual([['bo', 1], ['anna', 2], ['dina', 3], ['cato', 4]]);
  });

  it('all square after hole 18: the organiser’s rule decides, on all 18 holes', () => {
    // Anna wins hole 2 by three, Bo wins hole 17 by one.
    const cards = { anna: { 2: 3 }, bo: { 2: 6, 17: 3 } };
    const byRule = Object.fromEntries(
      MINI_CUP_TIE_RULES.map((tie) => {
        const result = play(buildKnockoutBallConfig({ bracket: LAST_ROUND, tie }), cards);
        const { winnerUserId, decision, match } = matchOf(result, 'final');
        expect(match?.result?.formatted).toBe('AS');
        return [tie, [winnerUserId, decision]];
      }),
    );
    expect(byRule).toEqual({
      last_hole_won: ['bo', { by: 'last_hole_won', holeNumber: 17 }],
      fewest_strokes: ['anna', { by: 'fewest_strokes', strokes: [71, 73] }],
    });
  });

  it('a hole is missing: the match is open, and its two players have no place', () => {
    const result = play(setup, { anna: { 1: 3, 18: null }, cato: { 1: 3, 2: 3 } });
    expect(matchOf(result, 'final')).toMatchObject({ status: 'playing', winnerUserId: null });
    expect(places(result)).toEqual([['anna', null], ['bo', null], ['cato', 3], ['dina', 4]]);
  });
});

describe('a match the organiser decided', () => {
  const setup = (bracket: KnockoutBracket, ...awarded: MiniCupAward[]) => ({
    ...buildKnockoutBallConfig({ bracket }),
    awarded,
  });

  it('an open match gets the player on that seat as winner, and no margin', () => {
    // Bo never came. Cato and Dina are decided on the course.
    const cards = { bo: Object.fromEntries(HOLES.map((h) => [h.number, null])), cato: { 1: 3 } };
    const open = play(setup(LAST_ROUND), cards);
    expect(matchOf(open, 'final').status).toBe('playing');

    for (const [seat, winner, loser] of [[1, 'anna', 'bo'], [2, 'bo', 'anna']] as const) {
      const result = play(setup(LAST_ROUND, { match: 'final', seat }), cards);
      expect(matchOf(result, 'final')).toMatchObject({
        status: 'decided',
        winnerUserId: winner,
        loserUserId: loser,
        decision: { by: 'organiser' },
        match: { result: null },
      });
      expect(places(result).slice(0, 2)).toEqual([[winner, 1], [loser, 2]]);
      expect(matchOf(result, 'bronze').decision).toEqual({ by: 'play' });
    }
  });

  it('a first match it decides gives the players of the matches after it', () => {
    const cards = { bo: { 9: null }, cato: { 1: 3, 10: 3 }, anna: { 11: 3, 12: 3 } };
    const waiting = play(setup(ROUND_1), cards);
    expect(matchOf(waiting, 'final').status).toBe('waiting');

    const result = play(setup(ROUND_1, { match: 'sf1', seat: 1 }), cards);
    expect(matchOf(result, 'final').sides).toEqual(['anna', 'cato']);
    expect(matchOf(result, 'bronze').sides).toEqual(['bo', 'dina']);
    expect(matchOf(result, 'final').winnerUserId).toBe('anna');
  });

  it('a match that was won on the course stands', () => {
    const cards = { anna: { 1: 3 } };
    const without = play(setup(LAST_ROUND), cards);
    expect(play(setup(LAST_ROUND, { match: 'final', seat: 2 }), cards)).toEqual(without);
    expect(matchOf(without, 'final')).toMatchObject({ winnerUserId: 'anna', decision: { by: 'play' } });
  });

  it('so does one the tie rule decided', () => {
    const result = play(setup(LAST_ROUND, { match: 'final', seat: 2 }));
    expect(matchOf(result, 'final')).toMatchObject({ winnerUserId: 'anna', decision: { by: 'setup_order' } });
  });

  it('a seat that is not in the match is passed over', () => {
    const cards = { anna: { 18: null } };
    const result = play(setup(LAST_ROUND, { match: 'final', seat: 3 }), cards);
    expect(matchOf(result, 'final')).toMatchObject({ status: 'playing', winnerUserId: null, decision: null });
  });

  it('a match that waits for a player waits on', () => {
    const cards = { bo: { 9: null } };
    const result = play(setup(ROUND_1, { match: 'final', seat: 1 }), cards);
    expect(matchOf(result, 'final')).toMatchObject({ status: 'waiting', winnerUserId: null });
  });

  it('with no strokes at all, decisions alone can decide the whole ball', () => {
    const awarded: MiniCupAward[] = [
      { match: 'sf1', seat: 2 },
      { match: 'sf2', seat: 3 },
      { match: 'final', seat: 3 },
      { match: 'bronze', seat: 1 },
    ];
    expect(places(play(setup(ROUND_1, ...awarded), {}, FOUR, 0))).toEqual([
      ['cato', 1],
      ['bo', 2],
      ['anna', 3],
      ['dina', 4],
    ]);
  });
});

describe('what the answer says about the ball', () => {
  it('carries the bracket, and nothing new for four players', () => {
    expect(play(buildKnockoutBallConfig({ bracket: LAST_ROUND })).bracket).toEqual(LAST_ROUND);
    expect(play(buildMiniCupConfig())).not.toHaveProperty('bracket');
    expect(play({ kind: 'mini_cup' })).not.toHaveProperty('bracket');
  });

  it('miniCupFinal invents no margin for a final the organiser decided', () => {
    const config = { ...buildKnockoutBallConfig({ bracket: LAST_ROUND }), awarded: [{ match: 'final', seat: 2 }] };
    const result = play(config, { bo: { 18: null } });
    expect(matchOf(result, 'final').winnerUserId).toBe('bo');
    expect(miniCupFinal(result)?.result).toBeNull();
  });
});
