import { describe, it, expect } from 'vitest';
import no from '@/messages/no.json';
import en from '@/messages/en.json';
import { inviteRefusalTexts, ROSTER_ERROR_CODES, shownRosterError } from './rosterErrorCodes';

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

describe('a player in another ball of the knockout (#3192)', () => {
  it.each([
    ['no', no],
    ['en', en],
  ])('%s: the same words as in the wizard', (_lang, messages) => {
    expect(messages.game.players.errorMessages).toMatchObject({ knockout_player_twice: messages.wizard.errors.knockout_player_twice });
  });
});

describe('shownRosterError', () => {
  it.each([
    ['roster_locked', 'active', 'roster_locked'],
    ['game_locked', 'active', 'game_locked'],
    ['roster_locked', 'finished', 'game_finished'],
    ['game_locked', 'finished', 'game_finished'],
    ['db_players', 'finished', 'db_players'],
    ['made_up', 'active', undefined],
    [undefined, 'active', undefined],
  ])('%s in a game that is %s → %s', (value, status, code) => {
    expect(shownRosterError(value, status)).toBe(code);
  });
});

describe('inviteRefusalTexts', () => {
  // The player list sends you to the e-mail field. Under that field the advice is no help.
  it.each([
    ['no', no, 'E-posten kom ikke fram. Prøv igjen.', 'Du kan bare legge til venner og folk du har spilt med.'],
    ['en', en, "The email didn't go through. Try again.", "You can only add friends and people you've played with."],
  ])('%s: what the e-mail field says', (_lang, messages, mailFailed, notAllowed) => {
    const sentences = messages.game.players.errorMessages;
    const texts = inviteRefusalTexts((code) => sentences[code], null);
    expect(texts.mail_failed).toBe(mailFailed);
    expect(texts.invite_not_allowed).toBe(notAllowed);
    expect(sentences.invite_not_allowed.startsWith(`${notAllowed} `)).toBe(true);
  });
});
