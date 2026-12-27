// Avstanden i Nærmest pinnen (Type A): hva det skrevne tallet betyr når spilleren
// trykker + eller −, eller forlater feltet. Grensene (0–99,9 m, halve meter) eies av
// `lib/games/sideContest`; her låses hvilket tall de brukes på.
import { leaveTyped, stepTyped } from './typedDistance';

describe('stepTyped: + og − regner fra tallet som står i feltet', () => {
  it.each<[string, string | null, number | null, -1 | 1, number | null]>([
    ['uten skrevet tall: fra det lagrede', null, 2, 1, 2.5],
    ['2,4 og +', '2,4', null, 1, 2.9],
    ['2,4 og −, uten lagret avstand', '2,4', null, -1, 1.9],
    ['det skrevne går foran det lagrede', '2.4', 7, 1, 2.9],
    ['tomt felt og +: en halv meter', '', 7, 1, 0.5],
    ['tomt felt og −: grå', '', 7, -1, null],
    ['ugyldig tall: fra det lagrede', '120', 2, 1, 2.5],
    ['ugyldig tall uten lagret avstand og −: grå', 'abc', null, -1, null],
    ['under en halv meter og −: grå', '0,3', 7, -1, null],
  ])('%s', (_name, typed, saved, direction, next) => {
    expect(stepTyped(typed, saved, direction)).toBe(next);
  });
});

describe('leaveTyped: når spilleren er ferdig i feltet', () => {
  it('et gyldig tall lagres', () => {
    expect(leaveTyped('3,1', null)).toEqual({ kind: 'save', distanceM: 3.1 });
    expect(leaveTyped('3.1', 2.4)).toEqual({ kind: 'save', distanceM: 3.1 });
  });
  it('samme tall som det lagrede, og et urørt felt, gir ingenting å lagre', () => {
    expect(leaveTyped('2,4', 2.4)).toEqual({ kind: 'unchanged' });
    expect(leaveTyped(null, 2.4)).toEqual({ kind: 'unchanged' });
    expect(leaveTyped('', null)).toEqual({ kind: 'unchanged' });
  });
  it('et tomt felt tar bort avstanden', () => {
    expect(leaveTyped('', 2.4)).toEqual({ kind: 'save', distanceM: null });
  });
  it('et ugyldig tall lagres ikke', () => {
    expect(leaveTyped('120', 2.4)).toEqual({ kind: 'invalid' });
    expect(leaveTyped('2,', null)).toEqual({ kind: 'invalid' });
  });
});
