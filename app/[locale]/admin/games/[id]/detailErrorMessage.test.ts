// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from 'next-intl';
import no from '@/messages/no.json';
import en from '@/messages/en.json';
import { ROSTER_ERROR_CODES } from '@/lib/games/rosterErrorCodes';
import { detailErrorMessage } from './detailErrorMessage';

/** Type A (#3199): the admin page has a sentence for every code the roster actions send. */
const locale = vi.hoisted(() => ({ current: 'no' as 'no' | 'en' }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: locale.current,
      messages: locale.current === 'no' ? no : en,
      namespace: namespace as never,
    }),
}));

const message = (code: string | undefined, gameStatus = 'active', team?: string) =>
  detailErrorMessage({ code, mode: undefined, count: undefined, team, gameStatus, pendingList: async () => '' });

describe.each(['no', 'en'] as const)('detailErrorMessage (%s)', (lang) => {
  beforeEach(() => {
    locale.current = lang;
  });

  it.each(ROSTER_ERROR_CODES)('%s has a sentence', async (code) => {
    const text = await message(code);
    expect(text?.trim()).toBeTruthy();
    expect(text).not.toContain('errorMessages');
  });

  it('a finished round is not called one in progress', async () => {
    const roster = (lang === 'no' ? no : en).game.players.errorMessages;
    expect(await message('roster_locked', 'finished')).toBe(roster.game_finished);
    expect(await message('roster_locked')).toBe(roster.roster_locked);
  });

  it('names the team whose strokes stop a move', async () => {
    expect(await message('team_has_strokes', 'active', '2')).toContain(lang === 'no' ? 'lag 2' : 'team 2');
  });

  // A refused withdrawal, approval or reopening.
  it('a round not in progress reads as on the roster page, and nothing about ending it', async () => {
    expect(await message('not_active', 'finished')).toBe(
      (lang === 'no' ? no : en).game.players.errorMessages.not_active,
    );
  });

  it('no code, or an unknown one, gives nothing', async () => {
    expect(await message(undefined)).toBeUndefined();
    expect(await message('made_up')).toBeUndefined();
  });
});
