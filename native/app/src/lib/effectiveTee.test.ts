// #3105: teen en spiller spiller fra (Type A).
import type { BundleTeeRatings } from '../data/gameBundle';
import { effectiveTee } from './effectiveTee';

function ratingsWith(slopeMens: number): BundleTeeRatings {
  return {
    lengthMeters: null,
    slopeMens,
    courseRatingMens: null,
    parTotalMens: null,
    slopeLadies: null,
    courseRatingLadies: null,
    parTotalLadies: null,
    slopeJuniors: null,
    courseRatingJuniors: null,
    parTotalJuniors: null,
  };
}

const ROUND = { teeBoxName: 'Gul', teeRatings: ratingsWith(125) };
const OWN = { teeBoxId: 'tee-red', teeBoxName: 'Rød', teeRatings: ratingsWith(112) };

describe('effectiveTee', () => {
  it('egen tee når teeBoxId er satt: navn og rating følger samme tee', () => {
    expect(effectiveTee(ROUND, OWN)).toEqual({ name: 'Rød', ratings: ratingsWith(112) });
  });

  it.each([
    ['uten teeBoxId', { teeBoxId: null, teeBoxName: null, teeRatings: null }],
    ['en spiller fra en bundel i cachen fra før feltene fantes', {}],
    ['ingen spiller', undefined],
    // Et navn uten id er rester, ikke en tee: rundens tee gjelder.
    ['teeBoxId null men et navn igjen', { teeBoxId: null, teeBoxName: 'Rød', teeRatings: ratingsWith(112) }],
  ])('%s: rundens tee', (_case, player) => {
    expect(effectiveTee(ROUND, player)).toEqual({ name: 'Gul', ratings: ratingsWith(125) });
  });

  it('egen tee uten lest rating gir null, ikke rundens rating', () => {
    expect(effectiveTee(ROUND, { teeBoxId: 'tee-red', teeBoxName: 'Rød', teeRatings: null })).toEqual({
      name: 'Rød',
      ratings: null,
    });
  });

  it('en runde uten tee gir null, aldri undefined', () => {
    expect(effectiveTee({ teeBoxName: null }, undefined)).toEqual({ name: null, ratings: null });
  });
});
