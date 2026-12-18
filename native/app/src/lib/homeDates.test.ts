// #2254: datoene på startboden — datolinja øverst og stubben på billetten.
//
// Suiten kjører med `TZ=UTC` (jest.config.js), og funksjonene leser enhetens
// lokaltid. Tidene her bygges derfor med lokale konstruktører
// (`new Date(år, måned, dag, …)`), så «rundt midnatt» betyr midnatt i den
// sonen koden faktisk regner i.
import { formatShortDateNb } from '../../../../lib/format/date';
import {
  formatDayMonthLong,
  diaryMonthLabel,
  formatDiaryDay,
  formatStubClock,
  formatStubDate,
  formatWeekdayDayMonth,
  localDateParts,
  teeOffProximityLocal,
} from './homeDates';

const at = (month0: number, day: number, hour = 12, minute = 0) =>
  new Date(2026, month0, day, hour, minute);

describe('formatWeekdayDayMonth', () => {
  it('gir ukedag med stor forbokstav, dag og hele månedsnavnet', () => {
    expect(formatWeekdayDayMonth(at(8, 29))).toBe('Tirsdag 29. september');
  });

  it('kjenner alle sju ukedagene', () => {
    // 28. september 2026 er en mandag.
    const days = [28, 29, 30].map((d) => formatWeekdayDayMonth(at(8, d)));
    const october = [1, 2, 3, 4].map((d) => formatWeekdayDayMonth(at(9, d)));
    expect([...days, ...october]).toEqual([
      'Mandag 28. september',
      'Tirsdag 29. september',
      'Onsdag 30. september',
      'Torsdag 1. oktober',
      'Fredag 2. oktober',
      'Lørdag 3. oktober',
      'Søndag 4. oktober',
    ]);
  });

  it('kjenner alle tolv månedene', () => {
    const months = Array.from({ length: 12 }, (_, m) =>
      formatWeekdayDayMonth(at(m, 15)).split(' ').pop(),
    );
    expect(months).toEqual([
      'januar',
      'februar',
      'mars',
      'april',
      'mai',
      'juni',
      'juli',
      'august',
      'september',
      'oktober',
      'november',
      'desember',
    ]);
  });

  it('bytter dag ved midnatt i lokaltid', () => {
    expect(formatWeekdayDayMonth(at(8, 29, 23, 59))).toBe('Tirsdag 29. september');
    expect(formatWeekdayDayMonth(at(8, 30, 0, 0))).toBe('Onsdag 30. september');
  });
});

describe('teeOffProximityLocal', () => {
  const now = at(8, 29, 23, 30);

  it('gir i dag, i morgen og antall dager fram til seks', () => {
    expect(teeOffProximityLocal(at(8, 29, 23, 45).toISOString(), now)).toEqual({
      kind: 'today',
    });
    // Et kvarter over midnatt er i morgen, selv om det er under en time unna.
    expect(teeOffProximityLocal(at(8, 30, 0, 15).toISOString(), now)).toEqual({
      kind: 'tomorrow',
    });
    expect(teeOffProximityLocal(at(9, 2, 9, 30).toISOString(), now)).toEqual({
      kind: 'days',
      days: 3,
    });
    expect(teeOffProximityLocal(at(9, 5, 9, 30).toISOString(), now)).toEqual({
      kind: 'days',
      days: 6,
    });
  });

  it('gir null for sju dager og mer, for en dag som er passert, og for manglende eller ugyldig tid', () => {
    expect(teeOffProximityLocal(at(9, 6, 9, 30).toISOString(), now)).toBeNull();
    expect(teeOffProximityLocal(at(8, 28, 9, 30).toISOString(), now)).toBeNull();
    expect(teeOffProximityLocal(null, now)).toBeNull();
    expect(teeOffProximityLocal('ikke en dato', now)).toBeNull();
  });

  it('teller kalenderdager over et årsskifte', () => {
    const newYearsEve = new Date(2026, 11, 31, 20, 0);
    expect(
      teeOffProximityLocal(new Date(2027, 0, 1, 10, 0).toISOString(), newYearsEve),
    ).toEqual({ kind: 'tomorrow' });
  });
});

describe('stubben på billetten', () => {
  it('gir kort ukedag foran den delte korte datoen', () => {
    const iso = at(9, 3, 9, 30).toISOString();
    expect(formatStubDate(iso)).toBe(`Lør ${formatShortDateNb(iso)}`);
    expect(formatStubDate(iso)).toBe('Lør 3. okt');
  });

  it('gir klokkeslettet med «kl.» foran', () => {
    expect(formatStubClock(at(9, 3, 9, 5).toISOString())).toBe('kl. 09:05');
  });

  it('en Dubai-runde: klokka og datoen på rundens klokke, «lokal tid» bare på klokka (#3099)', () => {
    // 20.12.2026 06:00 UTC er 10:00 i Dubai, og dagen er den samme.
    expect(formatStubClock('2026-12-20T06:00:00.000Z', 'Asia/Dubai')).toBe('kl. 10:00 lokal tid');
    expect(formatStubDate('2026-12-20T06:00:00.000Z', 'Asia/Dubai')).toBe('Søn 20. des');
    // Rundens dag skiller seg fra enhetens: 21:00 UTC lørdag er 01:00 søndag i Dubai.
    expect(formatStubDate('2026-12-19T21:00:00.000Z', 'Asia/Dubai')).toBe('Søn 20. des');
    expect(formatStubDate('2026-12-19T21:00:00.000Z')).toBe('Lør 19. des');
    // Oslo-runde: ingen «lokal tid».
    expect(formatStubClock('2026-12-20T06:00:00.000Z', 'Europe/Oslo')).toBe('kl. 07:00');
  });

  it('gir null for manglende og ugyldig tid', () => {
    expect(formatStubDate(null)).toBeNull();
    expect(formatStubDate('ikke en dato')).toBeNull();
    expect(formatStubClock(null)).toBeNull();
    expect(formatStubClock('ikke en dato')).toBeNull();
  });
});

// #2265: Rundedagboka. Dagen og ukedagen i datokolonnen, og overskriften over
// hver måned — alt i telefonens lokaltid.
describe('localDateParts', () => {
  it('leser år, måned (0–11) og dag i lokaltid', () => {
    expect(localDateParts(at(7, 31, 23, 30))).toEqual({ year: 2026, month: 7, day: 31 });
  });
});

describe('formatDiaryDay', () => {
  it('gir dagen og ukedagen i versaler, som «20 / LØR» i designet', () => {
    // 20. september 2026 er en søndag, 19. en lørdag.
    expect(formatDiaryDay(at(8, 19))).toEqual({ day: '19', weekday: 'Lør' });
    expect(formatDiaryDay(at(8, 16))).toEqual({ day: '16', weekday: 'Ons' });
  });

  it('holder seg på dagen rett før midnatt', () => {
    expect(formatDiaryDay(at(7, 31, 23, 59))).toEqual({ day: '31', weekday: 'Man' });
  });
});

describe('diaryMonthLabel', () => {
  it('gir bare måneden når året er undertittelens', () => {
    expect(diaryMonthLabel(2026, 8, 2026)).toBe('September');
  });

  it('tar med årstallet for et annet år', () => {
    expect(diaryMonthLabel(2025, 8, 2026)).toBe('September 2025');
  });
});

describe('formatDayMonthLong', () => {
  it('writes the whole month, in the phone’s own time', () => {
    expect(formatDayMonthLong(new Date(2026, 5, 14, 12).toISOString())).toBe('14. juni');
    expect(formatDayMonthLong(new Date(2026, 11, 23, 23, 30).toISOString())).toBe('23. desember');
    expect(formatDayMonthLong(null)).toBeNull();
    expect(formatDayMonthLong('ikke en dato')).toBeNull();
  });
});
