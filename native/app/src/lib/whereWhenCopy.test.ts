// native/app/src/lib/whereWhenCopy.test.ts
// #3097 PR 4: paritets-porten mellom ordene på appens «Hvor og når?» og nettets
// `messages/no.json`. Likheten kreves tegn for tegn, som i `readyCopy.test.ts`.
// Plassholderne fylles inn som nettets ICU-maler, så malene sammenlignes også.
import source from '../../../../messages/no.json';
import {
  describeAddTeeFailure,
  lastPlayedText,
  recentCardLineText,
  roundsThisSeasonText,
  shortDayText,
  teeRatingText,
  WHERE_WHEN_TEXT,
} from './whereWhenCopy';

const basics = source.wizard.sections.basics;
const hint = source.wizard.disabledHint;
const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));

/** Nettets `{count, plural, …} {season, select, …}` for ett tilfelle. */
function seasonTemplate(count: number, season: string): string {
  const plural = /one \{([^}]*)\} other \{([^}]*)\}/.exec(basics.roundsThisSeason)!;
  // Vinteren er malens `other`.
  const key = season === 'winter' ? 'other' : season;
  const select = new RegExp(`${key} \\{([^}]*)\\}`).exec(
    basics.roundsThisSeason.slice(basics.roundsThisSeason.indexOf('select,')),
  )!;
  return `${(count === 1 ? plural[1]! : plural[2]!).replace('#', String(count))} ${select[1]!}`;
}

describe('paritet med messages/no.json', () => {
  it('tittelen og banen', () => {
    expect(WHERE_WHEN_TEXT.title).toBe(source.wizard.stepTitle['3']);
    expect(WHERE_WHEN_TEXT.courseLabel).toBe(basics.courseLabel);
    expect(WHERE_WHEN_TEXT.recentKicker).toBe(basics.recentKicker);
    expect(WHERE_WHEN_TEXT.searchPlaceholder).toBe(basics.searchPlaceholder);
    expect(WHERE_WHEN_TEXT.noMatch).toBe(basics.noMatch);
    expect(WHERE_WHEN_TEXT.chosen).toBe(basics.chosen);
    expect(WHERE_WHEN_TEXT.nineHoles).toBe(basics.nineHoles);
    expect(WHERE_WHEN_TEXT.courseNotFoundHint).toBe(basics.courseNotFoundHint);
    expect(WHERE_WHEN_TEXT.courseCreateLink).toBe(basics.courseCreateLink);
  });

  it('hullene (#3198)', () => {
    expect(WHERE_WHEN_TEXT.holesLabel).toBe(basics.holesLabel);
    expect(WHERE_WHEN_TEXT.holesAll).toBe(basics.holesAll);
    expect(WHERE_WHEN_TEXT.holesFront).toBe(basics.holesFront);
    expect(WHERE_WHEN_TEXT.holesBack).toBe(basics.holesBack);
    expect(WHERE_WHEN_TEXT.holesNine).toBe(basics.holesNine);
    expect(WHERE_WHEN_TEXT.holesEighteen).toBe(basics.holesEighteen);
    expect(WHERE_WHEN_TEXT.holesTwiceHint).toBe(basics.holesTwiceHint);
  });

  it('teen', () => {
    expect(WHERE_WHEN_TEXT.teeLabel).toBe(basics.teeLabel);
    expect(WHERE_WHEN_TEXT.teeRatingMens).toBe(basics.teeRatingMens);
    expect(WHERE_WHEN_TEXT.teeRatingLadies).toBe(basics.teeRatingLadies);
    expect(WHERE_WHEN_TEXT.teeRatingJuniors).toBe(basics.teeRatingJuniors);
    expect(WHERE_WHEN_TEXT.teePlaceholderNoCourse).toBe(basics.teePlaceholderNoCourse);
  });

  it('tee-off, med de nye ordene «Senere», «Dato» og «Tid»', () => {
    expect(WHERE_WHEN_TEXT.teeOffLabel).toBe(basics.teeOffLabel);
    expect(WHERE_WHEN_TEXT.teeOffNow).toBe(basics.teeOffNow);
    expect(WHERE_WHEN_TEXT.teeOffLater).toBe(basics.teeOffLater);
    expect(WHERE_WHEN_TEXT.teeOffNowTitle).toBe(basics.teeOffNowTitle);
    expect(WHERE_WHEN_TEXT.teeOffNowBody).toBe(basics.teeOffNowBody);
    expect(WHERE_WHEN_TEXT.dateLabel).toBe(basics.dateLabel);
    expect(WHERE_WHEN_TEXT.today).toBe(basics.today);
    expect(WHERE_WHEN_TEXT.otherDay).toBe(basics.otherDay);
    expect(WHERE_WHEN_TEXT.timeLabel).toBe(basics.timeLabel);
    expect(WHERE_WHEN_TEXT.teeOffPastError).toBe(basics.teeOffPastError);
    expect(WHERE_WHEN_TEXT.shotgunLabel).toBe(basics.shotgunLabel);
    expect(WHERE_WHEN_TEXT.shotgunHint).toBe(basics.shotgunHint);
  });

  it('linjene under «Neste»', () => {
    expect(WHERE_WHEN_TEXT.blockNoCourse).toBe(hint.step3NoCourse);
    expect(WHERE_WHEN_TEXT.blockNoTee).toBe(hint.step3NoTee);
    expect(WHERE_WHEN_TEXT.blockTeeOffPast).toBe(hint.step3TeeOffPast);
  });

  it('kortlinjene: runder i sesongen og sist spilt', () => {
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
      for (const count of [1, 3]) expect(roundsThisSeasonText(count, season)).toBe(seasonTemplate(count, season));
    }
    expect(lastPlayedText('12. aug')).toBe(fill(basics.lastPlayed, { date: '12. aug' }));
  });
});

describe('kortlinja og tee-merket, som nettets RecentCoursePicker og TeeButtons', () => {
  it('«Sist 12. aug», med året når det er et annet år', () => {
    expect(shortDayText('2026-08-12', false)).toBe('12. aug');
    expect(shortDayText('2025-08-12', true)).toBe('12. aug 2025');
  });

  it('setter 9 hull og linja sammen med «·»', () => {
    expect(recentCardLineText({ kind: 'season', count: 3, season: 'autumn' }, true)).toBe('9 hull · 3 runder i høst');
    expect(recentCardLineText({ kind: 'chosen' }, false)).toBe('Valgt');
    expect(recentCardLineText({ kind: 'last', day: '2026-08-12', withYear: false }, false)).toBe('Sist 12. aug');
    expect(recentCardLineText(null, false)).toBe('');
  });

  it('«herre · dame · junior»', () => {
    expect(teeRatingText({ hasMens: true, hasLadies: true, hasJuniors: false })).toBe('herre · dame');
    expect(teeRatingText({ hasMens: false, hasLadies: false, hasJuniors: true })).toBe('junior');
  });
});

describe('«Legg til tee»: hver feil har en setning', () => {
  it.each([
    'offline',
    'no-web-base-url',
    'unauthorized',
    'network',
    'read_failed',
    'invalid',
    'no_changes',
    'blocked_word',
    'text_too_long',
    'not_found',
    'hole_count_locked',
    'rate_limited',
    'failed',
  ] as const)('%s', (reason) => {
    expect(describeAddTeeFailure(reason)).toMatch(/\.$/);
  });
});
