import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import { ROUND_BUNDLE_CODES, bundleLock } from './roundBundle';

// #3174: a cup group's scorecard and the matches that read its strokes change
// together. Every refusal says where the change is made instead.
describe('a round and the matches that read it', () => {
  it.each([
    [{ is_round_card: true, source_game_id: null }, 'round_card_locked'],
    [{ is_round_card: false, source_game_id: 'card-1' }, 'derived_match_locked'],
    [{ is_round_card: false, source_game_id: null }, null],
    [{}, null],
  ])('%o → %s', (game, code) => {
    expect(bundleLock(game)).toBe(code);
  });

  it.each(ROUND_BUNDLE_CODES)('%s has a sentence in both languages', (code) => {
    for (const messages of [no, en]) expect(messages.admin.game.errors[code].length).toBeGreaterThan(40);
  });

  it('the sentences name the button that moves the round', () => {
    for (const messages of [no, en]) {
      const { errors, cta } = messages.admin.game;
      const button = messages.game.home.moveGameLink;
      expect(errors.round_card_locked).toContain(button);
      expect(errors.derived_match_locked).toContain(button);
      expect(errors.bundle_host_locked).toContain(button);
      expect(cta.scheduledMoveButton).toBe(button);
    }
  });
});
