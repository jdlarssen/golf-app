// Type A: hva hullsiden får vite om minicupen, regnet av telefonens slag.
import { cupBundle, cupScores, UNKNOWN_SETUP } from '../test/miniCupFixtures';
import { homeBundle, homePlayer } from '../test/homeFixtures';
import { miniCupHoleFor, miniCupResultFor } from './miniCupGame';

describe('miniCupHoleFor', () => {
  it('semifinalen: linja, radene og slagene i matchen', () => {
    const cup = miniCupHoleFor(
      cupBundle({ handicaps: { selma: 10, aksel: 15, tuva: 10, even: 10 } }),
      cupScores({ through: 4, lost: { aksel: [3], even: [1] } }),
      'selma',
      5,
    )!;
    expect(cup.line?.title).toBe('Semifinale mot Aksel');
    expect(cup.seatLine('aksel')).toBe('Møter deg · får 1 slag');
    expect(cup.seatLine('tuva')).toBe('Møter Even');
    expect(cup.strokes('aksel')).toBe(1);
    expect(cup.strokes('selma')).toBe(0);
  });

  it('finalen: slagene følger motstanderen på hull 10, ikke semifinalen', () => {
    const cup = miniCupHoleFor(
      cupBundle({ handicaps: { selma: 20, aksel: 20, tuva: 8, even: 8 } }),
      cupScores({ through: 9 }),
      'selma',
      10,
    )!;
    expect(cup.line?.title).toBe('Finale mot Tuva');
    expect(cup.strokes('selma')).toBe(1);
    expect(cup.strokes('tuva')).toBe(0);
  });

  it('før finalen er satt opp, er slagene ukjente og ikke 0', () => {
    const cup = miniCupHoleFor(cupBundle(), cupScores({ through: 5 }), 'selma', 10)!;
    expect(cup.line?.title).toBe('Finalene venter');
    expect(cup.strokes('selma')).toBeNull();
    expect(cup.seatLine('tuva')).toBeNull();
  });

  it('runden er ferdig med en åpen semifinale: ingen finale å vente på', () => {
    // Selma slår Aksel 2&1 på hull 8. Tuva og Even mangler hull 9.
    const line = (status: string, userId: string, hole: number) =>
      miniCupHoleFor(cupBundle({ game: { status } }), cupScores({ through: 8 }), userId, hole)!.line;
    expect(line('finished', 'selma', 8)).toEqual({
      title: 'Du vant semifinalen',
      sub: '2&1 mot Aksel på hull 8',
      side: null,
    });
    expect(line('finished', 'tuva', 8)).toMatchObject({ title: 'Semifinale mot Even', side: null });
    expect(line('finished', 'selma', 12)).toBeNull();
    // Mens den pågår, og før start, er hull 10 fortsatt det som venter.
    expect(line('active', 'selma', 12)?.title).toBe('Finalen venter');
    expect(line('scheduled', 'tuva', 8)?.side).toEqual(['Hull 10:', 'finaler']);
  });

  it('et oppsett appen ikke kjenner, sies rett ut', () => {
    const cup = miniCupHoleFor(
      cupBundle({ game: { modeConfig: UNKNOWN_SETUP } }),
      cupScores({ through: 4 }),
      'selma',
      5,
    )!;
    expect(cup.line).toEqual({
      title: 'Appen kjenner ikke dette oppsettet ennå',
      sub: 'Oppdater appen. Du kan fortsatt føre slag.',
      side: null,
    });
    expect(cup.strokes('selma')).toBeNull();
  });

  it('andre formater har ingen minicup', () => {
    const bundle = homeBundle({ players: [homePlayer({ userId: 'me' })] });
    expect(miniCupHoleFor(bundle, [], 'me', 1)).toBeNull();
    expect(miniCupResultFor(bundle, [])).toBeNull();
  });
});
