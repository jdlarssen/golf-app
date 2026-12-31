// `nextUnfilledHole`: hullet «Fortsett runden» peker på. Selve CTA-tilstanden
// bor i `lib/games/primaryCtaState.ts` og testes der (#2228).
import { nextUnfilledHole } from './primaryCtaState';

describe('nextUnfilledHole', () => {
  it('en tom hullliste gir hull 1, aldri undefined', () => {
    expect(nextUnfilledHole([], []).nextHole).toBe(1);
  });

  it.each<[string, number[], number]>([
    ['tom runde starter på hull 1', [], 1],
    ['hopper over hullene som er ført', [1, 2, 3], 4],
    ['finner hullet som ble hoppet over', [1, 2, 4, 5], 3],
    ['full runde faller tilbake til hull 1', Array.from({ length: 18 }, (_, i) => i + 1), 1],
  ])('%s', (_label: string, filled: number[], expected: number) => {
    expect(nextUnfilledHole(filled).nextHole).toBe(expected);
  });

  // #2752: andre halvdel av en delt cup-dag eier hull 10–18.
  const BACK_NINE = [10, 11, 12, 13, 14, 15, 16, 17, 18];
  it.each<[string, number[], number]>([
    ['tom andre halvdel starter på hull 10', [], 10],
    ['finner neste i halvdelen', [10, 11], 12],
    ['full andre halvdel faller tilbake til hull 10', BACK_NINE, 10],
  ])('%s', (_label: string, filled: number[], expected: number) => {
    expect(nextUnfilledHole(filled, BACK_NINE).nextHole).toBe(expected);
  });

  // Shotgun: flighten startet på hull 10 og har spilt 10–14. Knappen peker på
  // 15, ikke på hull 1 (samme regel som nettsiden).
  it('shotgun følger flightens egen start, og en flight fra hull 10 gjør det i alle runder (#3174)', () => {
    const ALL = Array.from({ length: 18 }, (_, i) => i + 1);
    expect(nextUnfilledHole([10, 11, 12, 13, 14], ALL, 'shotgun').nextHole).toBe(15);
    expect(nextUnfilledHole([10, 11, 12, 13, 14], ALL, 'first_tee').nextHole).toBe(15);
    // Rundt hjørnet: 15–18 og 1 → neste er 2.
    expect(nextUnfilledHole([15, 16, 17, 18, 1], ALL, 'shotgun').nextHole).toBe(2);
  });
});
