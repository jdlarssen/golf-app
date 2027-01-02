// #3113 (Type A): linjene over kortet etter runden.
import { roundCardResultLine, roundCardSubtitle, vsParSpoken } from './roundCardCopy';

const totals = { played: 18, holeCount: 18, brutto: 85, netto: 69, points: 29 };

describe('roundCardResultLine', () => {
  it('poeng i stableford-familien, slag ellers, med handicapdelen etter', () => {
    expect(roundCardResultLine({ totals, points: true, handicapPart: { kind: 'course', value: 16 } })).toBe(
      'Resultat: 29 poeng · Banehandicap 16',
    );
    expect(roundCardResultLine({ totals, points: false, handicapPart: { kind: 'playing', value: 12 } })).toBe(
      'Resultat: 85 slag · Spillehandicap 12',
    );
    expect(roundCardResultLine({ totals, points: false, handicapPart: { kind: 'course', value: -2 } })).toBe(
      'Resultat: 85 slag · Banehandicap +2',
    );
  });

  it('poeng under null har det lange minustegnet (#3209)', () => {
    expect(roundCardResultLine({ totals: { ...totals, points: -3 }, points: true, handicapPart: null })).toBe('Resultat: −3 poeng');
  });

  it('slagene når poengene er ukjente, og ingen resultat uten spilte hull', () => {
    expect(roundCardResultLine({ totals: { ...totals, points: null }, points: true, handicapPart: null })).toBe(
      'Resultat: 85 slag',
    );
    expect(
      roundCardResultLine({ totals: { ...totals, played: 0 }, points: true, handicapPart: { kind: 'team', value: 5 } }),
    ).toBe('Lagshandicap 5');
    expect(roundCardResultLine({ totals: { ...totals, played: 0 }, points: false, handicapPart: null })).toBeNull();
  });
});

describe('roundCardSubtitle', () => {
  it('bane og tee, det som finnes', () => {
    expect(roundCardSubtitle('Byneset', 'Gul')).toBe('Byneset · Gul tee');
    expect(roundCardSubtitle('Byneset', null)).toBe('Byneset');
    expect(roundCardSubtitle(null, null)).toBeNull();
  });
});

// #3042 K16-1: «+14» og «E» leses som tegn; skjermleseren får tavlas ord.
describe('vsParSpoken', () => {
  it.each([
    [14, '14 over par'],
    [-2, '2 under par'],
    [0, 'På par'],
  ])('%i → %s', (vsPar, spoken) => {
    expect(vsParSpoken(vsPar)).toBe(spoken);
  });
});
