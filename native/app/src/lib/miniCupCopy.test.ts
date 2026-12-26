// Type A: tekstene er nettets, og `miniCupT` fyller dem ut som next-intl gjør.
import source from '../../../../messages/no.json';
import { miniCupBoard, miniCupHoleLine, miniCupSeatLine } from '../../../../lib/leaderboard/miniCupText';
import { miniCupRound } from '../../../../lib/games/__fixtures__/miniCupRound';
import { MINI_CUP_TEXT, miniCupT } from './miniCupCopy';

const NAMES: Record<string, string> = { a: 'Selma', b: 'Aksel', c: 'Tuva', d: 'Even' };
const nameOf = (id: string) => NAMES[id] ?? id;

describe('tekstene om minicupen', () => {
  it('er `miniCup` i messages/no.json, tegn for tegn', () => {
    expect(MINI_CUP_TEXT).toEqual(source.miniCup);
  });

  it('velger gren og fyller navnet inni grenen', () => {
    expect(miniCupT('seat.meets', { who: 'you', name: 'Selma' })).toBe('Møter deg');
    expect(miniCupT('seat.meets', { who: 'other', name: 'Selma' })).toBe('Møter Selma');
    expect(miniCupT('tieShort.last_hole_won', { who: 'other', name: 'Tuva' })).toBe('Tuva vant et hull sist.');
    expect(miniCupT('against', { match: 'bronze', name: 'Even' })).toBe('Bronsefinale mot Even');
  });

  it('kaster på en ukjent nøkkel', () => {
    expect(() => miniCupT('finnes.ikke')).toThrow('unknown key');
  });

  it('gir hele setninger fra den delte tekstmodulen', () => {
    const result = miniCupRound({ through: 13, finalHole10: 5 });
    const opts = { t: miniCupT, nameOf };
    expect(miniCupHoleLine(result, { ...opts, userId: 'a', holeNumber: 14 })).toEqual({
      title: 'Finale mot Tuva',
      sub: 'Du leder med 1 hull etter hull 13',
      side: ['Bronse:', 'Aksel mot Even'],
    });
    expect(miniCupSeatLine(result, { ...opts, userId: 'c', viewerId: 'a', holeNumber: 14 })).toBe('Møter deg');
    const said = JSON.stringify(miniCupBoard(result, { ...opts, anyStrokes: true }));
    expect(said).toContain('Etter hull 13');
    expect(said).not.toMatch(/\{\w+[,}]|<gold>/);
  });
});
