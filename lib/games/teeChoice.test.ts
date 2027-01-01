import { describe, it, expect } from 'vitest';
import {
  formPlayerTeeBox,
  ALL_TEE_GENDERS,
  profileTeeGender,
  ratedTeeGender,
  resolveTeeGender,
  storedTeeChoice,
  teeAvailabilityOf,
  teeChoiceToDb,
  teeChoiceFromDb,
} from './teeChoice';
import type { TeeBoxRatings } from './teeRating';

// #2209: the one rule every path that puts a player in a game uses. The two
// rules it composes are covered where they live (`playerGenderDefault.test.ts`,
// `clampGenderToTee.test.ts`); what is covered here is the composition and the
// tee → availability reading, which is where a lady silently landing on the
// men's rating would hide.

const FULL_TEE: TeeBoxRatings = {
  slope_mens: 130,
  course_rating_mens: 71.2,
  par_total_mens: 72,
  slope_ladies: 128,
  course_rating_ladies: 73.1,
  par_total_ladies: 73,
  slope_juniors: 120,
  course_rating_juniors: 68.5,
  par_total_juniors: 72,
};

const MENS_ONLY_TEE: TeeBoxRatings = {
  ...FULL_TEE,
  slope_ladies: null,
  course_rating_ladies: null,
  par_total_ladies: null,
  slope_juniors: null,
  course_rating_juniors: null,
  par_total_juniors: null,
};

const MENS_ONLY = { M: true, D: false, J: false };

const LADY = { gender: 'ladies', level: 'normal' };
const JUNIOR = { gender: 'mens', level: 'junior' };
const JUNIOR_GIRL = { gender: 'ladies', level: 'junior' };
const MAN = { gender: 'mens', level: 'normal' };
const UNKNOWN = { gender: null, level: null };

describe('resolveTeeGender (#2209)', () => {
  it.each([
    ['dame', null, LADY, ALL_TEE_GENDERS, 'D'],
    ['junior', null, JUNIOR, ALL_TEE_GENDERS, 'J'],
    ['ukjent profil', null, UNKNOWN, ALL_TEE_GENDERS, 'M'],
    ['manglende profil', null, null, ALL_TEE_GENDERS, 'M'],
    ['dame på tee med bare herrerating', null, LADY, MENS_ONLY, 'M'],
    ['overstyring slår profil', 'M', LADY, ALL_TEE_GENDERS, 'M'],
    ['overstyring klemmes også', 'D', MAN, MENS_ONLY, 'M'],
    // #3097 C: the junior girl on a tee without junior rating, from the profile.
    ['juniorjente på herre+dame-tee', null, JUNIOR_GIRL, { M: true, D: true, J: false }, 'D'],
  ] as const)('%s', (_label, override, profile, avail, expected) => {
    expect(resolveTeeGender(override, profile, avail)).toBe(expected);
  });
});

describe('storedTeeChoice', () => {
  it.each([
    ['dame lagret som Herre på herre-tee: profilen gir det samme', 'M', LADY, MENS_ONLY, null],
    ['dame lagret som Herre på tee med dametall: et valg', 'M', LADY, ALL_TEE_GENDERS, 'M'],
    ['dame lagret som Dame: profilen', 'D', LADY, ALL_TEE_GENDERS, null],
    ['juniorjente lagret som Dame uten juniortall: profilen', 'D', JUNIOR_GIRL, { M: true, D: true, J: false }, null],
    ['ukjent profil lagret som Dame: et valg', 'D', UNKNOWN, ALL_TEE_GENDERS, 'D'],
  ] as const)('%s', (_label, stored, profile, avail, expected) => {
    expect(storedTeeChoice(stored, profile, avail)).toBe(expected);
  });
});

describe('teeAvailabilityOf (#2209)', () => {
  it('gir alle tre når ingen tee er kjent', () => {
    expect(teeAvailabilityOf(null)).toEqual(ALL_TEE_GENDERS);
    expect(teeAvailabilityOf(undefined)).toEqual(ALL_TEE_GENDERS);
  });

  it('leser en fullt ratet tee som alle tre', () => {
    expect(teeAvailabilityOf(FULL_TEE)).toEqual({ M: true, D: true, J: true });
  });

  // Same rule as the start code (`getRatingForGender`): one missing field
  // makes the whole set unusable for that category.
  it('et ufullstendig sett gir false for den kategorien', () => {
    expect(teeAvailabilityOf({ ...FULL_TEE, par_total_ladies: null })).toEqual({
      M: true,
      D: false,
      J: true,
    });
    expect(teeAvailabilityOf(MENS_ONLY_TEE)).toEqual(MENS_ONLY);
  });
});

describe('teeChoiceToDb (#2209)', () => {
  it.each([
    ['M', 'mens'],
    ['D', 'ladies'],
    ['J', 'juniors'],
  ] as const)('%s → %s', (choice, expected) => {
    expect(teeChoiceToDb(choice)).toBe(expected);
  });
});

describe('profileTeeGender (#2209)', () => {
  it.each([
    ['dame på fullt ratet tee', LADY, FULL_TEE, 'ladies'],
    ['junior på fullt ratet tee', JUNIOR, FULL_TEE, 'juniors'],
    ['herre på fullt ratet tee', MAN, FULL_TEE, 'mens'],
    ['ukjent profil', UNKNOWN, FULL_TEE, 'mens'],
    ['dame uten tee', LADY, null, 'ladies'],
    ['junior uten tee', JUNIOR, null, 'juniors'],
    ['dame på tee med bare herrerating', LADY, MENS_ONLY_TEE, 'mens'],
    ['junior på tee uten juniorrating', JUNIOR, { ...FULL_TEE, slope_juniors: null }, 'mens'],
    // #3097 C: the junior girl on a men's + ladies' tee plays from the ladies' set.
    ['juniorjente på tee uten juniorrating', JUNIOR_GIRL, { ...FULL_TEE, slope_juniors: null }, 'ladies'],
  ] as const)('%s', (_label, profile, tee, expected) => {
    expect(profileTeeGender(profile, tee)).toBe(expected);
  });
});

describe('teeChoiceFromDb (#3097)', () => {
  it('is the inverse of teeChoiceToDb, and unknown is M', () => {
    for (const c of ['M', 'D', 'J'] as const) expect(teeChoiceFromDb(teeChoiceToDb(c))).toBe(c);
    expect(teeChoiceFromDb('other')).toBe('M');
  });
});

// #3105: the player's own tee as the form posts it (`player_${pid}_tee_box`).
describe('formPlayerTeeBox (#3105)', () => {
  const ROUND = 'tee-yellow';
  const COURSE_TEES = new Set(['tee-yellow', 'tee-red', 'tee-white']);
  const fd = (entries: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(entries)) f.set(k, v);
    return f;
  };

  it.each<[string, Record<string, string>, string | null | undefined]>([
    ['a tee on the course → that tee', { player_kari_tee_box: 'tee-red' }, 'tee-red'],
    ['empty → the round\'s tee (null)', { player_kari_tee_box: '' }, null],
    ['the round\'s own tee → null (no exception)', { player_kari_tee_box: ROUND }, null],
    ['a tee the course does not list → null', { player_kari_tee_box: 'tee-elsewhere' }, null],
    ['not sent → undefined (the stored tee stands)', {}, undefined],
  ])('%s', (_label, entries, expected) => {
    expect(formPlayerTeeBox(fd(entries), 'kari', ROUND, COURSE_TEES)).toBe(expected);
  });
});

describe('ratedTeeGender (#3174)', () => {
  const MENS = { slope_mens: 120, course_rating_mens: 70, par_total_mens: 72 };
  const NONE = {
    slope_mens: null, course_rating_mens: null, par_total_mens: null,
    slope_ladies: null, course_rating_ladies: null, par_total_ladies: null,
    slope_juniors: null, course_rating_juniors: null, par_total_juniors: null,
  };
  it.each([
    ['ladies on a tee with men’s numbers only', 'ladies', { ...NONE, ...MENS }, 'mens'],
    ['mens there', 'mens', { ...NONE, ...MENS }, 'mens'],
    ['mens on a tee with ladies’ numbers only', 'mens', { ...NONE, slope_ladies: 120, course_rating_ladies: 70, par_total_ladies: 72 }, 'ladies'],
    ['a tee with no numbers keeps the category', 'ladies', NONE, 'ladies'],
    ['no tee known keeps the category', 'ladies', null, 'ladies'],
  ] as const)('%s', (_name, stored, tee, expected) => {
    expect(ratedTeeGender(stored, tee)).toBe(expected);
  });
});
