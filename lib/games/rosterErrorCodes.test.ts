import { describe, it, expect } from 'vitest';
import no from '@/messages/no.json';
import en from '@/messages/en.json';
import { ROSTER_ERROR_CODES } from './rosterErrorCodes';

/**
 * Type A (#3199): every code the roster actions send has a sentence. The actions
 * take only these codes (`rosterErrorHref`), and both pages look them up here.
 */
describe('ROSTER_ERROR_CODES', () => {
  it.each([
    ['no', no],
    ['en', en],
  ])('%s: a sentence for each code, and no sentence without a code', (_lang, messages) => {
    const sentences = messages.game.players.errorMessages;
    expect(Object.keys(sentences).sort()).toEqual([...ROSTER_ERROR_CODES].sort());
    expect(Object.values(sentences).every((s) => s.trim().length > 0)).toBe(true);
  });
});
