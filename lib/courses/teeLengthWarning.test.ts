import { createTranslator } from 'next-intl';
import { describe, it, expect } from 'vitest';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import {
  getTeeLengthWarning,
  type TeeLengthWarning,
  type TeeLengthWarningInput,
} from './teeLengthWarning';

const emptyTee: TeeLengthWarningInput = {
  length_meters: '',
  slope_mens: '',
  course_rating_mens: '',
  slope_ladies: '',
  course_rating_ladies: '',
  slope_juniors: '',
  course_rating_juniors: '',
};

describe('getTeeLengthWarning', () => {
  describe('no active gender', () => {
    it('returns null when no gender block has any data, even with extreme length', () => {
      expect(
        getTeeLengthWarning({ ...emptyTee, length_meters: '500' }),
      ).toBeNull();
      expect(
        getTeeLengthWarning({ ...emptyTee, length_meters: '12000' }),
      ).toBeNull();
    });
  });

  describe('mens only', () => {
    const mens: TeeLengthWarningInput = {
      ...emptyTee,
      slope_mens: '125',
      course_rating_mens: '70.5',
    };

    it('returns null at lower boundary 5300', () => {
      expect(
        getTeeLengthWarning({ ...mens, length_meters: '5300' }),
      ).toBeNull();
    });

    it('returns null at upper boundary 6600', () => {
      expect(
        getTeeLengthWarning({ ...mens, length_meters: '6600' }),
      ).toBeNull();
    });

    it('returns null mid-range', () => {
      expect(
        getTeeLengthWarning({ ...mens, length_meters: '6000' }),
      ).toBeNull();
    });

    it('warns «short» below 5300', () => {
      expect(getTeeLengthWarning({ ...mens, length_meters: '4500' })).toEqual(
        { length: 'short', tee: 'mens', min: 5300, max: 6600 },
      );
    });

    it('warns «long» above 6600', () => {
      expect(getTeeLengthWarning({ ...mens, length_meters: '7500' })).toEqual(
        { length: 'long', tee: 'mens', min: 5300, max: 6600 },
      );
    });
  });

  describe('ladies only', () => {
    const ladies: TeeLengthWarningInput = {
      ...emptyTee,
      slope_ladies: '130',
      course_rating_ladies: '72.0',
    };

    it('returns null mid-range 5000', () => {
      expect(
        getTeeLengthWarning({ ...ladies, length_meters: '5000' }),
      ).toBeNull();
    });

    it('warns «short» below 4700', () => {
      expect(getTeeLengthWarning({ ...ladies, length_meters: '4500' })).toEqual(
        { length: 'short', tee: 'ladies', min: 4700, max: 5900 },
      );
    });

    it('warns «long» above 5900', () => {
      expect(getTeeLengthWarning({ ...ladies, length_meters: '6100' })).toEqual(
        { length: 'long', tee: 'ladies', min: 4700, max: 5900 },
      );
    });
  });

  describe('juniors only', () => {
    const juniors: TeeLengthWarningInput = {
      ...emptyTee,
      slope_juniors: '120',
      course_rating_juniors: '68.0',
    };

    it('returns null mid-range', () => {
      expect(
        getTeeLengthWarning({ ...juniors, length_meters: '5000' }),
      ).toBeNull();
    });

    it('warns «long» above 5600', () => {
      expect(
        getTeeLengthWarning({ ...juniors, length_meters: '5700' }),
      ).toEqual({ length: 'long', tee: 'juniors', min: 4400, max: 5600 });
    });

    it('warns «short» below 4400', () => {
      expect(getTeeLengthWarning({ ...juniors, length_meters: '4000' })).toEqual(
        { length: 'short', tee: 'juniors', min: 4400, max: 5600 },
      );
    });
  });

  describe('union: mens + ladies', () => {
    const both: TeeLengthWarningInput = {
      ...emptyTee,
      slope_mens: '125',
      course_rating_mens: '70.5',
      slope_ladies: '130',
      course_rating_ladies: '72.0',
    };

    it('returns null at union boundaries 4700 and 6600', () => {
      expect(
        getTeeLengthWarning({ ...both, length_meters: '4700' }),
      ).toBeNull();
      expect(
        getTeeLengthWarning({ ...both, length_meters: '6600' }),
      ).toBeNull();
    });

    it('warns «short» below union min', () => {
      expect(getTeeLengthWarning({ ...both, length_meters: '4500' })).toEqual(
        { length: 'short', tee: 'mensLadies', min: 4700, max: 6600 },
      );
    });

    it('warns «long» above union max', () => {
      expect(getTeeLengthWarning({ ...both, length_meters: '6700' })).toEqual(
        { length: 'long', tee: 'mensLadies', min: 4700, max: 6600 },
      );
    });
  });

  describe('union: mens + juniors', () => {
    const tee: TeeLengthWarningInput = {
      ...emptyTee,
      slope_mens: '125',
      course_rating_mens: '70.5',
      slope_juniors: '120',
      course_rating_juniors: '68.0',
    };

    it('warns above union with herre-/juniortee text', () => {
      expect(getTeeLengthWarning({ ...tee, length_meters: '6800' })).toEqual(
        { length: 'long', tee: 'mensJuniors', min: 4400, max: 6600 },
      );
    });
  });

  describe('union: ladies + juniors', () => {
    const tee: TeeLengthWarningInput = {
      ...emptyTee,
      slope_ladies: '130',
      course_rating_ladies: '72.0',
      slope_juniors: '120',
      course_rating_juniors: '68.0',
    };

    it('warns above union with dame-/juniortee text', () => {
      expect(getTeeLengthWarning({ ...tee, length_meters: '6100' })).toEqual(
        { length: 'long', tee: 'ladiesJuniors', min: 4400, max: 5900 },
      );
    });
  });

  describe('union: all three genders', () => {
    const all: TeeLengthWarningInput = {
      ...emptyTee,
      slope_mens: '125',
      course_rating_mens: '70.5',
      slope_ladies: '130',
      course_rating_ladies: '72.0',
      slope_juniors: '120',
      course_rating_juniors: '68.0',
    };

    it('returns null at union boundaries 4400 and 6600', () => {
      expect(
        getTeeLengthWarning({ ...all, length_meters: '4400' }),
      ).toBeNull();
      expect(
        getTeeLengthWarning({ ...all, length_meters: '6600' }),
      ).toBeNull();
    });

    it('warns «long» above union with all-genders text', () => {
      expect(getTeeLengthWarning({ ...all, length_meters: '7000' })).toEqual(
        { length: 'long', tee: 'all', min: 4400, max: 6600 },
      );
    });

    it('warns «short» below union with all-genders text', () => {
      expect(getTeeLengthWarning({ ...all, length_meters: '4000' })).toEqual(
        { length: 'short', tee: 'all', min: 4400, max: 6600 },
      );
    });
  });

  describe('partial gender activation', () => {
    it('treats gender as active when only slope is filled', () => {
      const tee: TeeLengthWarningInput = {
        ...emptyTee,
        slope_mens: '125',
        length_meters: '4500',
      };
      expect(getTeeLengthWarning(tee)).toEqual(
        { length: 'short', tee: 'mens', min: 5300, max: 6600 },
      );
    });

    it('treats gender as active when only CR is filled', () => {
      const tee: TeeLengthWarningInput = {
        ...emptyTee,
        course_rating_mens: '70.5',
        length_meters: '4500',
      };
      expect(getTeeLengthWarning(tee)).toEqual(
        { length: 'short', tee: 'mens', min: 5300, max: 6600 },
      );
    });
  });

  describe('invalid or empty length', () => {
    const mens: TeeLengthWarningInput = {
      ...emptyTee,
      slope_mens: '125',
      course_rating_mens: '70.5',
    };

    it('returns null for empty length string', () => {
      expect(
        getTeeLengthWarning({ ...mens, length_meters: '' }),
      ).toBeNull();
    });

    it('returns null for non-numeric length', () => {
      expect(
        getTeeLengthWarning({ ...mens, length_meters: 'abc' }),
      ).toBeNull();
    });

    it('returns null for whitespace-only length', () => {
      expect(
        getTeeLengthWarning({ ...mens, length_meters: '   ' }),
      ).toBeNull();
    });
  });
});

// #3199: the sentence stood in the code, in Norwegian, also for English readers.
describe('the sentence, in both languages', () => {
  const say = (locale: 'no' | 'en', warning: TeeLengthWarning) =>
    locale === 'no'
      ? createTranslator({ locale, messages: no, namespace: 'courseForm.form' })('teeLengthWarning', warning)
      : createTranslator({ locale, messages: en, namespace: 'courseForm.form' })('teeLengthWarning', warning);

  it.each<[TeeLengthWarning['tee'], string, string]>([
    ['mens', 'herretee', "men's tee"],
    ['ladies', 'dametee', "women's tee"],
    ['juniors', 'juniortee', 'junior tee'],
    ['mensLadies', 'dame-/herretee', "men's and women's tee"],
    ['mensJuniors', 'herre-/juniortee', "men's and junior tee"],
    ['ladiesJuniors', 'dame-/juniortee', "women's and junior tee"],
    ['all', 'tee for alle kjønn', 'tee for all genders'],
  ])('%s', (tee, norwegian, english) => {
    const range = { tee, min: 4400, max: 6600 };
    expect(say('no', { length: 'short', ...range })).toBe(`Uvanlig kort for norsk ${norwegian} (4400–6600 m).`);
    expect(say('no', { length: 'long', ...range })).toBe(`Uvanlig lang for norsk ${norwegian} (4400–6600 m).`);
    expect(say('en', { length: 'short', ...range })).toBe(`Unusually short for a Norwegian ${english} (4400–6600 m).`);
    expect(say('en', { length: 'long', ...range })).toBe(`Unusually long for a Norwegian ${english} (4400–6600 m).`);
  });
});
