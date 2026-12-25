import { describe, expect, it } from 'vitest';
import { seatsAddedByPlan, seatsFreedByPlan } from './rosterEdit';

// Type A (#2482, U12 F5): a save that removes players and lowers the cap in
// one go is checked against the seats left after the removals.

const row = (user_id: string, team_number: number | null = null, withdrawn_at: string | null = null) => ({
  user_id,
  team_number,
  withdrawn_at,
});

describe('seatsFreedByPlan', () => {
  it('no deletes → 0', () => {
    expect(seatsFreedByPlan([row('a'), row('b')], [], 2)).toBe(0);
  });

  it('each active player outside a team gives back one seat', () => {
    expect(seatsFreedByPlan([row('a'), row('b'), row('c')], ['a', 'c'], 2)).toBe(2);
  });

  it('a withdrawn row holds no seat, so it gives none back', () => {
    expect(seatsFreedByPlan([row('a', null, '2026-10-01T10:00:00Z')], ['a'], 2)).toBe(0);
    expect(seatsFreedByPlan([row('a', 1, '2026-10-01T10:00:00Z')], ['a'], 1)).toBe(0);
  });

  it('a removed teammate frees nothing: the team keeps its size', () => {
    expect(seatsFreedByPlan([row('a', 1), row('b', 1)], ['a'], 2)).toBe(0);
  });

  it('where everyone plays alone the number is a seat, not a team, so a removed player gives one back (#3199)', () => {
    // A minicup with a cap of 4: four drawn players and a fifth without a seat.
    const five = [row('a', 1), row('b', 2), row('c', 3), row('d', 4), row('e')];
    expect(seatsFreedByPlan(five, ['b'], 1)).toBe(1);
    expect(seatsFreedByPlan(five, ['b', 'e'], 1)).toBe(2);
  });

  it('a delete that is not on the prior roster counts nothing', () => {
    expect(seatsFreedByPlan([row('a')], ['x'], 1)).toBe(0);
  });
});

describe('seatsAddedByPlan', () => {
  const added = (user_id: string, team_number: number | null = null) => ({ user_id, team_number });

  it('each new player outside a team, or where everyone plays alone, takes one seat', () => {
    expect(seatsAddedByPlan([row('a')], [added('b'), added('c')], 2)).toBe(2);
    expect(seatsAddedByPlan([row('a', 1)], [added('b', 1), added('c', 2)], 1)).toBe(2);
  });

  it('a new team takes its full size once; a new teammate takes a seat the team already holds', () => {
    expect(seatsAddedByPlan([row('a', 1)], [added('b', 2), added('c', 2)], 2)).toBe(2);
    expect(seatsAddedByPlan([row('a', 1)], [added('b', 2)], 4)).toBe(4);
    expect(seatsAddedByPlan([row('a', 1)], [added('b', 1)], 2)).toBe(0);
  });

  it('a team where everyone has withdrawn holds nothing, so a new player there takes the full size', () => {
    expect(seatsAddedByPlan([row('a', 1, '2026-10-01T10:00:00Z')], [added('b', 1)], 2)).toBe(2);
  });
});
