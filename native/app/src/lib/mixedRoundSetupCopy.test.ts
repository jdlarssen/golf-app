// Type A (#3209): setningene som settes sammen av en del og navnene.
import type { MixedRoundPart } from '../../../../lib/games/mixedRound';
import { pointsLine, whoText } from './mixedRoundSetupCopy';

const NAMES = ['Selma', 'Aksel', 'Tuva', 'Even'];
const all = (fields: object = {}, from = 4, to = 6) =>
  ({ from, to, game: 'all', per: 'hole', tie: 'none', points: 1, ...fields }) as MixedRoundPart;

describe('hvem som er på lag eller møtes', () => {
  const pair = (game: string, pairing: string) => ({ ...all(), game, pairing }) as MixedRoundPart;
  it.each([
    [pair('best_ball', '12-34'), 'Selma og Aksel mot Tuva og Even'],
    [pair('best_ball', '14-23'), 'Selma og Even mot Aksel og Tuva'],
    [pair('singles', '14-23'), 'Selma mot Even, Aksel mot Tuva'],
    [all(), 'Laveste netto tar hullet'],
  ])('%#: %s', (part, text) => {
    expect(whoText(part, NAMES, 'net')).toBe(text);
  });

  it('alle mot alle med brutto', () => {
    expect(whoText(all(), NAMES, 'gross')).toBe('Laveste score tar hullet');
  });
});

describe('linja om poengene', () => {
  it.each<[object, string | null]>([
    [{}, null],
    [{ points: 2 }, '2 poeng per hull'],
    [{ tie: 'half' }, '0,5 poeng ved likt'],
    [{ tie: 'half', points: 2 }, '2 poeng per hull, 1 ved likt'],
    [{ tie: 'carry' }, 'Poenget flyttes ved likt'],
    [{ tie: 'carry', points: 2 }, '2 poeng per hull, flyttes ved likt'],
    [{ per: 'part' }, '1 poeng samlet'],
    [{ per: 'part', points: 3 }, '3 poeng samlet'],
    [{ per: 'part', points: 3, tie: 'half' }, '3 poeng samlet, 1,5 ved likt'],
    [{ to: 4 }, null],
    [{ to: 4, points: 2 }, '2 poeng'],
    [{ to: 4, tie: 'half' }, '0,5 poeng ved likt'],
    [{ to: 4, tie: 'half', points: 2 }, '2 poeng, 1 ved likt'],
  ])('%j gir %s', (fields, line) => {
    expect(pointsLine(all(fields))).toBe(line);
  });

  it('best ball har ingen regel for likt', () => {
    const part = { from: 1, to: 9, game: 'best_ball', pairing: '12-34', per: 'part', points: 3 } as MixedRoundPart;
    expect(pointsLine(part)).toBe('3 poeng samlet');
  });
});
