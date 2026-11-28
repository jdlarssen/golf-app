// #3019, type A: tekstene som bygges av navn og tall.
import {
  blockConfirmMessage,
  blockedCountLine,
  blockedWordLine,
  FILTER_FIELDS,
  firstBlockedWordLine,
  firstOf,
  reportPersonRow,
} from './moderationCopy';

describe('moderationCopy', () => {
  it('fornavnet er første ord, og et tomt navn får plassholderen', () => {
    expect(firstOf('Kristian Holm')).toBe('Kristian');
    expect(firstOf('  ')).toBe('Ukjent');
    expect(reportPersonRow(null)).toBe('Rapporter Ukjent');
  });

  it.each([
    [null, undefined],
    [0, 'Ingen'],
    [1, '1 person'],
    [2, '2 personer'],
  ])('«Blokkerte» med %s gir %s', (count, line) => {
    expect(blockedCountLine(count)).toBe(line);
  });

  it('spørsmålet før blokkering bruker fornavnet to ganger', () => {
    expect(blockConfirmMessage('Kristian Holm')).toBe(
      'Da er dere ikke venner lenger, og Kristian kan ikke legge deg til i runder eller cuper. Kristian får ikke beskjed.',
    );
  });

  it('ordfilteret har feltets navn først, som tegning 14', () => {
    expect(blockedWordLine('Kallenavnet')).toBe('Kallenavnet har et ord som ikke er lov i Tørny. Velg et annet.');
    expect(blockedWordLine('Premieteksten', 'en annen')).toBe(
      'Premieteksten har et ord som ikke er lov i Tørny. Velg en annen.',
    );
  });

  it('sjekken før skrivingen gir linja for det første feltet med et ord fra lista', () => {
    const fields = [
      { field: FILTER_FIELDS.name, value: 'Ola Nordmann' },
      { field: FILTER_FIELDS.prize, value: 'Twat-pokalen', other: 'en annen' as const },
      { field: FILTER_FIELDS.sponsor, value: 'wanker AS' },
    ];
    expect(firstBlockedWordLine(fields)).toBe(blockedWordLine('Premieteksten', 'en annen'));
    expect(firstBlockedWordLine([{ field: FILTER_FIELDS.nickname, value: null }])).toBeNull();
    expect(firstBlockedWordLine([{ field: FILTER_FIELDS.course, value: 'Fitjar Golfklubb' }])).toBeNull();
  });
});
