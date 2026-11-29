// #3019, type A: tekstene som bygges av navn og tall.
import {
  ORGANISER_ROLE,
  blockAlsoFailed,
  blockAlsoLabel,
  blockConfirmMessage,
  blockConfirmTitle,
  blockPersonRow,
  blockPersonSub,
  blockedCountLine,
  blockedTitle,
  blockedWordLine,
  FILTER_FIELDS,
  firstBlockedWordLine,
  firstOf,
  personName,
  reportPersonBody,
  reportPersonRow,
  reportPersonTitle,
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

  // #3030: arrangøren som ikke spiller har ikke noe navn appen kan lese. Raden
  // står som «arrangøren», med liten forbokstav midt i en setning og stor først.
  it('arrangøren uten navn: hver tekst leser riktig, og ingen blir «Ukjent»', () => {
    const who = ORGANISER_ROLE;
    expect(blockPersonRow(who)).toBe('Blokker arrangøren');
    expect(reportPersonRow(who)).toBe('Rapporter arrangøren');
    expect(reportPersonTitle(who)).toBe('Rapporter arrangøren');
    expect(blockAlsoLabel(who)).toBe('Blokker arrangøren også');
    expect(blockConfirmTitle(who)).toBe('Blokker arrangøren?');
    expect(blockedTitle(who)).toBe('Arrangøren er blokkert');
    expect(personName(who)).toBe('Arrangøren');
    expect(blockPersonSub(who)).toBe(
      'Arrangøren kan ikke legge deg til i runder eller sende deg venneforespørsel.',
    );
    expect(reportPersonBody(who)).toBe('Arrangøren får ikke vite hvem som har rapportert.');
    expect(blockConfirmMessage(who)).toBe(
      'Da er dere ikke venner lenger, og arrangøren kan ikke legge deg til i runder eller cuper. Arrangøren får ikke beskjed.',
    );
    expect(blockAlsoFailed(who)).toBe('Blokkeringen ble ikke lagret. Prøv igjen med «Blokker arrangøren».');
  });

  it('en spiller med navn får teksten som før', () => {
    expect(blockPersonRow('Kristian Holm')).toBe('Blokker Kristian');
    expect(blockedTitle('Kristian Holm')).toBe('Kristian Holm er blokkert');
    expect(blockPersonSub('Kristian Holm')).toBe(
      'Kristian kan ikke legge deg til i runder eller sende deg venneforespørsel.',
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
