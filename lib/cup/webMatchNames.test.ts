import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import { ROUND_MATCH_TYPES } from './roundBuild';
import { roundMatchLabel } from './roundMatchText';
import { roundGroupLabel } from './roundPlan';
import { withMatchNames } from './webMatchNames';

const norwegian = createTranslator({ locale: 'no', messages: no, namespace: 'cup' });
const english = createTranslator({ locale: 'en', messages: en, namespace: 'cup' });

const RANGES = [{ from: 1, to: 18 }, { from: 4, to: 6 }, { from: 5, to: 5 }];
const built = ROUND_MATCH_TYPES.flatMap((gameMode) =>
  RANGES.map((holes) => ({ gameMode, holes, matchLabel: roundMatchLabel(gameMode, holes) })),
);

describe('the names of the matches on the web (#3174)', () => {
  it('Norwegian: every built match has the name that is stored', () => {
    expect(withMatchNames(built, norwegian)).toEqual(built);
  });

  it('English: the type and the holes', () => {
    expect(withMatchNames(built, english).map((match) => match.matchLabel)).toEqual(
      ['Singles', 'Best ball', 'Best ball', 'Greensome', 'Foursomes'].flatMap((type) => [
        `${type} · whole round`,
        `${type} · holes 4–6`,
        `${type} · hole 5`,
      ]),
    );
  });

  it('a group scorecard: «Gruppe 2» and «Group 2»', () => {
    const card = { matchLabel: roundGroupLabel(2), isRoundCard: true };
    expect([norwegian, english].map((t) => withMatchNames([card], t)[0].matchLabel)).toEqual(['Gruppe 2', 'Group 2']);
  });

  it('a numbered single: «Singel 2» and «Singles 2»', () => {
    const match = { matchLabel: 'Singel 2', gameMode: 'singles_matchplay', holes: RANGES[0] };
    expect([norwegian, english].map((t) => withMatchNames([match], t)[0].matchLabel)).toEqual(['Singel 2', 'Singles 2']);
  });

  it.each([
    ['a single with more in its name', { matchLabel: 'Singel 2 på brygga', gameMode: 'singles_matchplay', holes: RANGES[0] }],
    ['another type of match called «Singel 2»', { matchLabel: 'Singel 2', gameMode: 'fourball_matchplay', holes: RANGES[0] }],
    ['a numbered match of another type', { matchLabel: 'Greensome 2', gameMode: 'greensome_matchplay', holes: RANGES[0] }],
    ['a match without a name', { matchLabel: null, gameMode: 'singles_matchplay', holes: RANGES[0] }],
    ['a match without holes', { matchLabel: 'Singel · hele runden', gameMode: 'singles_matchplay' }],
  ])('English: %s keeps what is stored', (_what, match) => {
    expect(withMatchNames([match], english)).toEqual([match]);
  });
});
