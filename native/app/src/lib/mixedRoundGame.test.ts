// Type A: hva hullsiden og Hjem får vite om Byttelag, regnet av telefonens slag.
import { homeBundle, homePlayer } from '../test/homeFixtures';
import { cupScores } from '../test/miniCupFixtures';
import { mixedBundle, UNKNOWN_MIXED_SETUP } from '../test/mixedRoundFixtures';
import { mixedRoundHoleFor, mixedRoundHomeLineFor } from './mixedRoundGame';

const hole = (
  scores: ReturnType<typeof cupScores>,
  holeNumber: number,
  opts: { bundle?: ReturnType<typeof mixedBundle>; userId?: string; hidden?: boolean } = {},
) =>
  mixedRoundHoleFor(opts.bundle ?? mixedBundle(), scores, {
    userId: opts.userId ?? 'selma',
    holeNumber,
    standingsHidden: opts.hidden ?? false,
  });

describe('mixedRoundHoleFor', () => {
  it('nye lag fra hull 9 til hull 10: linja, radene og slagene følger delen', () => {
    const bundle = mixedBundle({ handicaps: { selma: 10, aksel: 10, tuva: 10, even: 28 } });
    const nine = hole(cupScores({ through: 8, lost: {} }), 9, { bundle })!;
    expect(nine.line).toEqual({
      title: 'Du spiller med Tuva',
      sub: 'Best ball mot Aksel og Even · 1 poeng',
      side: ['Hull 10:', 'singler'],
    });
    expect(nine.seatLine('tuva')).toBe('På laget ditt');
    // 90 % av 18 slag er 16.
    expect(nine.strokes('even')).toBe(1);

    const ten = hole(cupScores({ through: 9, lost: {} }), 10, { bundle })!;
    expect(ten.line).toEqual({ title: 'Du møter Even', sub: 'Singel · 1 poeng', side: ['Hull 13:', 'best ball'] });
    expect(ten.seatLine('even')).toBe('Møter deg · får 1 slag');
    expect(ten.seatLine('tuva')).toBe('Møter Aksel');
    expect(ten.strokes('selma')).toBe(0);
  });

  it('hintet: når noen har score og matchen din mangler en', () => {
    const lacksOne = cupScores({ through: 3, next: ['selma'] });
    expect(hole(lacksOne, 4)!.hint).toMatch(/^Hullet gir poeng når alle har score\./);
    expect(hole(cupScores({ through: 3 }), 4)!.hint).toBeNull();
    expect(hole(cupScores({ through: 4 }), 4)!.hint).toBeNull();
    // Et slettet slag er ingen score.
    expect(hole(lacksOne.map((s) => (s.holeNumber === 4 ? { ...s, strokes: null } : s)), 4)!.hint).toBeNull();
  });

  it('et oppsett appen ikke kjenner: linja sier det, og lover ikke føring', () => {
    const cup = hole(cupScores({ through: 4 }), 5, { bundle: mixedBundle({ game: { modeConfig: UNKNOWN_MIXED_SETUP } }) })!;
    expect(cup.line).toEqual({ title: 'Appen kjenner ikke dette oppsettet ennå', sub: 'Oppdater appen.', side: null });
    expect(cup.strokes('selma')).toBeNull();
    expect(cup.seatLine('tuva')).toBeNull();
    expect(cup.hint).toBeNull();
  });

  it('andre formater har ingen linje', () => {
    const bundle = homeBundle({ players: [homePlayer({ userId: 'me' })] });
    expect(mixedRoundHoleFor(bundle, [], { userId: 'me', holeNumber: 1, standingsHidden: false })).toBeNull();
    expect(mixedRoundHomeLineFor(bundle, [], 'me')).toBeNull();
  });
});
