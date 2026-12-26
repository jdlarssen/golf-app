import { describe, expect, it } from 'vitest';
import { isFourSeat, seatFourPlayers } from './fourSeats';

// The seats of the minicup (#3199) and Byttelag (#3209).

describe('isFourSeat', () => {
  it.each([1, 2, 3, 4])('%s er en plass', (seat) => {
    expect(isFourSeat(seat)).toBe(true);
  });

  it.each([0, 5, -1, 1.5, NaN, null])('%s er ingen plass', (seat) => {
    expect(isFourSeat(seat)).toBe(false);
  });
});

describe('seatFourPlayers', () => {
  const seats = (numbers: (number | null)[]) =>
    seatFourPlayers(numbers.map((team_number, i) => ({ user_id: `u${i}`, team_number }))).map(
      (p) => [p.team_number, p.flight_number],
    );

  it('uten plasser: rekkefølgen i lista er plass 1 til 4, alle i samme flight', () => {
    expect(seats([null, null, null, null])).toEqual([[1, 1], [2, 1], [3, 1], [4, 1]]);
  });

  it('plassene som er satt, står, og resten får de ledige', () => {
    expect(seats([4, 3, 2, 1])).toEqual([[4, 1], [3, 1], [2, 1], [1, 1]]);
    expect(seats([null, 1, null, 2])).toEqual([[3, 1], [1, 1], [4, 1], [2, 1]]);
  });

  it('samme plass to ganger og et tall utenfor 1–4: den første beholder, resten får en ledig', () => {
    expect(seats([2, 2, 7, 0])).toEqual([[2, 1], [1, 1], [3, 1], [4, 1]]);
  });

  it('en femte spiller får ingen plass, og da heller ingen flight', () => {
    expect(seats([null, null, null, null, null]).at(-1)).toEqual([null, null]);
  });
});
