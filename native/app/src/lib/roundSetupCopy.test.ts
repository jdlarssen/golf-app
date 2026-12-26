// #3174: setningene i oppsettet av en cuprunde som regnes ut av tallene.
import { newGame } from '../../../../lib/cup/roundDraft';
import { generateFailureText } from './cupGenerateCopy';
import { coverageText, gameCountLine, groupsReadyLine, partLines, roundFailureText, roundSubtitle } from './roundSetupCopy';

it.each([
  [[{ from: 1, to: 18 }], 'på alle hullene'],
  [[{ from: 10, to: 18 }, { from: 1, to: 9 }], 'på alle hullene'],
  [[{ from: 1, to: 6 }, { from: 13, to: 18 }], 'på hull 1–6 og 13–18'],
  [[{ from: 4, to: 9 }, { from: 5, to: 5 }, { from: 12, to: 12 }], 'på hull 4–9 og 12'],
])('coverageText %j', (ranges, expected) => {
  expect(coverageText(ranges)).toBe(expected);
});

it('linjene i en blokk: poengene er per match når det er to', () => {
  expect(partLines('singles', 2)).toEqual({ matches: '2 matcher', points: '2 poeng per match' });
  expect(partLines('bestBall', 1.5)).toEqual({ matches: '1 match', points: '1,5 poeng' });
});

it('antallet matcher i et spill', () => {
  expect(gameCountLine(newGame('s', 'singles', 9))).toBe('2 matcher på hver del, 4 matcher for hver gruppe.');
  expect(gameCountLine(newGame('s', 'singles', 18))).toBe('2 matcher for hver gruppe.');
});

it.each([
  [1, 'Appen har satt opp gruppa'],
  [2, 'Appen har satt opp begge gruppene'],
  [3, 'Appen har satt opp alle 3 gruppene'],
])('groupsReadyLine %i', (count, expected) => {
  expect(groupsReadyLine(count)).toBe(expected);
});

it('linja under tittelen, med og uten starttid', () => {
  expect(roundSubtitle('2027-05-08T12:00:00.000Z', 'Bjørkli', 3)).toBe('Lørdag 8. mai · Bjørkli · 3 grupper');
  expect(roundSubtitle(null, 'Bjørkli', 1)).toBe('Bjørkli · 1 gruppe');
});

it('serverens setning går foran, og en ukjent kode har også en setning', () => {
  expect(roundFailureText('invalid_round_setup', 'Fordi.')).toBe('Fordi.');
  expect(roundFailureText('too_many_matches')).toMatch(/maks 300 matcher/);
  expect(roundFailureText('insert_failed')).toBe('Klarte ikke å opprette matchene. Prøv igjen.');
});

it('en spiller som bare har byttet lag, er fortsatt med i cupen', () => {
  expect(roundFailureText('not_members')).toMatch(/byttet lag/);
  expect(roundFailureText('not_members')).not.toBe(generateFailureText('not_members'));
});
