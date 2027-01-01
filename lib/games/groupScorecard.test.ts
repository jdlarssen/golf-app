import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import { isGroupScorecard, resultPlace } from './groupScorecard';

const PLAIN = { kind: 'solo_strokeplay', team_size: 1 };
const TEAM_BALL = { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 6, format: 'foursomes_matchplay' }] };

describe('isGroupScorecard (#3174)', () => {
  it.each([
    ['a round card', { is_round_card: true, mode_config: PLAIN }, true],
    ['a team-ball card whose cup is deleted: 0274 clears the flag', { is_round_card: false, mode_config: TEAM_BALL }, true],
    ['an ordinary stroke play', { is_round_card: false, mode_config: PLAIN }, false],
    ['a caller that did not read the flag', { mode_config: PLAIN }, false],
  ])('%s', (_name, game, expected) => {
    expect(isGroupScorecard({ game_mode: 'solo_strokeplay', ...game })).toBe(expected);
  });
});

describe('what the finish texts promise (#3174)', () => {
  const game = { game_mode: 'solo_strokeplay' as const, mode_config: PLAIN };
  it.each([
    ['a round card in a cup', { ...game, is_round_card: true, tournament_id: 'cup-1' }, 'cup'],
    ['a team-ball card whose cup is deleted', { ...game, mode_config: TEAM_BALL, tournament_id: null }, 'none'],
    ['a cup match', { ...game, game_mode: 'best_ball' as const, tournament_id: 'cup-1' }, 'board'],
    ['an ordinary round', { ...game, tournament_id: null }, 'board'],
  ])('%s: the result is read in: %s', (_what, played, place) => {
    expect(resultPlace(played)).toBe(place);
  });

  const TEXTS = [
    ['game.home', 'finishGameHint'],
    ['game.finish', 'subtitlePlain'],
    ['game.finish', 'explanationAllowWd'],
    ['game.finish', 'explanationNoWd'],
    ['game.finish', 'allSubmittedNote'],
    ['admin.game.banners', 'finished'],
    ['admin.game.cta', 'allReadyBody'],
    ['admin.game.buttons', 'endGameConfirm'],
    ['admin.game.finishAnyway', 'bodyWithWd'],
    ['admin.game.finishAnyway', 'bodyNoWd'],
  ];
  it.each([
    ['no' as const, no, 'Resultatet kommer når cupen avsluttes.'],
    ['en' as const, en, 'The result comes when the cup is finished.'],
  ])('%s: the board only where there is one, and the cup only where the round is in one', (locale, messages, cupText) => {
    const t = createTranslator({ locale, messages, onError: (error) => { throw error; } });
    const say = (path: string[], result: string) =>
      String(t.markup(path.join('.') as never, { result, inCup: String(result === 'cup'), name: 'G1', andApproved: '', notDelivered: (s: string) => s, withdrawn: (s: string) => s } as never));
    for (const path of TEXTS) {
      expect([say(path, 'cup'), say(path, 'none'), say(path, 'board')].map((s) => [/leaderboard|se resultate(t|ne)|see the result/i.test(s), s.includes(cupText)])).toEqual([
        [false, true],
        [false, false],
        [true, false],
      ]);
    }
  });
});
