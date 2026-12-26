// Type A: tekstene er nettets, og `mixedRoundT` fyller dem ut som next-intl gjør.
import source from '../../../../messages/no.json';
import {
  mixedRoundBoard,
  mixedRoundHoleLine,
  mixedRoundHomeLine,
  mixedRoundSeatLine,
} from '../../../../lib/leaderboard/mixedRoundText';
import { mixedRoundResult } from '../../../../lib/games/__fixtures__/mixedRound';
import { MIXED_ROUND_TEXT, mixedRoundT } from './mixedRoundCopy';

const NAMES: Record<string, string> = { a: 'Selma', b: 'Aksel', c: 'Tuva', d: 'Even' };
const opts = { t: mixedRoundT, nameOf: (id: string) => NAMES[id] ?? id };

describe('tekstene om Byttelag', () => {
  it('er `mixedRound` i messages/no.json, tegn for tegn', () => {
    expect(MIXED_ROUND_TEXT).toEqual(source.mixedRound);
  });

  it('skriver halve poeng med komma og velger gren', () => {
    expect(mixedRoundT('points', { n: 7.5 })).toBe('7,5\u00a0poeng');
    expect(mixedRoundT('figure', { n: 0.5 })).toBe('0,5');
    expect(mixedRoundT('seat.meets', { who: 'you', name: 'Selma' })).toBe('Møter deg');
    expect(mixedRoundT('withdraw.missing', { who: 'other', name: 'Even', count: 2, holes: '7–8' })).toBe(
      'Even mangler score på hull 7–8. Er de spilt, før scorene først.',
    );
  });

  it('kaster på en ukjent nøkkel', () => {
    expect(() => mixedRoundT('finnes.ikke')).toThrow('unknown key');
  });

  it('gir hele setninger fra den delte tekstmodulen', () => {
    const result = mixedRoundResult();
    expect(mixedRoundHoleLine(result, { ...opts, userId: 'a', holeNumber: 9, standingsHidden: false, hasScore: () => true })).toEqual({
      title: 'Du møter Aksel',
      sub: 'Singel · 2\u00a0poeng',
      side: ['Hull 10:', 'alle mot alle'],
    });
    expect(mixedRoundSeatLine(result, { ...opts, userId: 'b', viewerId: 'a', holeNumber: 9, hasScore: () => true })).toBe('Møter deg');
    expect(mixedRoundHomeLine(result, { t: mixedRoundT, userId: 'a' })).toEqual({
      title: '1. plass',
      sub: 'av 4 spillere\n7,5 poeng etter 18 hull',
    });
    const said = JSON.stringify(mixedRoundBoard(result, { ...opts, anyStrokes: true, finished: true }));
    expect(said).toContain('Etter 18 hull');
    expect(said).not.toMatch(/\{\w+[,}]|#/);
  });
});
