import { describe, it, expect } from 'vitest';
import { buildRoundInserts, type RoundCardInsert, type RoundMatchInsert } from './roundPlan';
import type { RoundSetup } from './roundBuild';

// Type A: a built round (#3174) becomes one scorecard per group and the matches
// that read it.

const HOLES_1_9 = { from: 1, to: 9 };
const HOLES_10_18 = { from: 10, to: 18 };

const group = (s: string) => ({
  players: [
    { userId: `a1${s}`, team: 1 as const },
    { userId: `b1${s}`, team: 2 as const },
    { userId: `a2${s}`, team: 1 as const },
    { userId: `b2${s}`, team: 2 as const },
  ],
  sides: {
    bb: { side1: [`a1${s}`, `a2${s}`], side2: [`b1${s}`, `b2${s}`] },
    s1: { side1: [`a1${s}`], side2: [`b1${s}`] },
    s2: { side1: [`a1${s}`], side2: [`b2${s}`] },
  },
});

const SETUP: RoundSetup = {
  teamBall: [],
  matches: [
    { id: 'bb', type: 'fourball_matchplay', holes: { from: 1, to: 18 }, winPoints: 2, tiePoints: 1, allowancePct: 90 },
    { id: 's1', type: 'singles_matchplay', holes: HOLES_1_9, winPoints: null, tiePoints: null, allowancePct: 100 },
    { id: 's2', type: 'singles_matchplay', holes: HOLES_10_18, winPoints: 1, tiePoints: 0.5, allowancePct: 95 },
  ],
  groups: [group('x'), group('y')],
};

describe('buildRoundInserts', () => {
  const rows = buildRoundInserts(SETUP);
  const cards = rows.filter((r): r is RoundCardInsert => r.kind === 'roundCard');
  const matches = rows.filter((r): r is RoundMatchInsert => r.kind === 'roundMatch');

  it('gives each group one scorecard with its players on their own cup team', () => {
    expect(cards.map(({ label, side1, side2, flightIndex }) => ({ label, side1, side2, flightIndex }))).toEqual([
      { label: 'Gruppe 1', side1: ['a1x', 'a2x'], side2: ['b1x', 'b2x'], flightIndex: 1 },
      { label: 'Gruppe 2', side1: ['a1y', 'a2y'], side2: ['b1y', 'b2y'], flightIndex: 2 },
    ]);
  });

  it('every match reads the scorecard of its own group', () => {
    expect(matches).toHaveLength(6);
    for (const match of matches) {
      const card = cards.find((c) => c.id === match.sourceId);
      const onCard = [...card!.side1, ...card!.side2];
      expect(onCard).toEqual(expect.arrayContaining([...match.side1, ...match.side2]));
      expect(match.flightIndex).toBe(card!.flightIndex);
    }
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  });

  it('a match carries its own holes, points and handicap share', () => {
    const last = matches.at(-1);
    expect(last).toMatchObject({
      format: 'singles_matchplay',
      label: 'Singel · hull 10–18',
      holes: HOLES_10_18,
      winPoints: 1,
      tiePoints: 0.5,
      allowancePct: 95,
      side1: ['a1y'],
      side2: ['b2y'],
    });
    expect(matches[0].label).toBe('Best ball · hele runden');
  });
});
