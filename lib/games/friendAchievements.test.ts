import { describe, it, expect } from 'vitest';
import {
  achievementRecipients,
  friendWorthyMoments,
  rareShotMoments,
  rareShotRecipients,
} from './friendAchievements';
import { parForGender, type HoleScore } from '@/lib/stats/achievements';
import type { GameMode } from '@/lib/scoring/modes/types';
import { isAereslisteKind } from '@/lib/stats/aeresliste';
import { tallyRareMoments } from '@/lib/stats/rareMoments';

/** One hole: `strokes` on a hole of `par`. */
const hole = (holeNumber: number, strokes: number | null, par: number): HoleScore => ({
  holeNumber,
  strokes,
  par,
});

describe('friendWorthyMoments', () => {
  it('par 4 in 2 is an eagle', () => {
    expect(friendWorthyMoments([hole(4, 2, 4)], 'stableford')).toEqual([
      { kind: 'eagle', holeNumber: 4 },
    ]);
  });

  it('par 5 in 2 is an albatross', () => {
    expect(friendWorthyMoments([hole(9, 2, 5)], 'solo_strokeplay')).toEqual([
      { kind: 'albatross', holeNumber: 9 },
    ]);
  });

  it('par 3 in 1 is a hole-in-one, never an eagle as well', () => {
    expect(friendWorthyMoments([hole(7, 1, 3)], 'stableford')).toEqual([
      { kind: 'hole_in_one', holeNumber: 7 },
    ]);
  });

  it('par 4 in 1 is a hole-in-one', () => {
    expect(friendWorthyMoments([hole(12, 1, 4)], 'stableford')).toEqual([
      { kind: 'hole_in_one', holeNumber: 12 },
    ]);
  });

  it('a birdie, a par, an unplayed hole and a hole without par give nothing', () => {
    expect(
      friendWorthyMoments(
        [hole(1, 3, 4), hole(2, 4, 4), hole(3, null, 4), hole(4, 2, 0)],
        'stableford',
      ),
    ).toEqual([]);
  });

  it('gives every moment of the round, sorted by hole', () => {
    expect(
      friendWorthyMoments([hole(12, 3, 5), hole(3, 1, 3), hole(8, 4, 4)], 'best_ball'),
    ).toEqual([
      { kind: 'hole_in_one', holeNumber: 3 },
      { kind: 'eagle', holeNumber: 12 },
    ]);
  });

  it('skips every hole in a scramble: the stroke is the team’s', () => {
    expect(friendWorthyMoments([hole(4, 2, 4), hole(7, 1, 3)], 'texas_scramble')).toEqual([]);
  });

  it('skips every hole in foursomes: one ball per team', () => {
    expect(friendWorthyMoments([hole(4, 2, 4), hole(7, 1, 3)], 'foursomes_matchplay')).toEqual([]);
  });

  it('counts holes 1–6 in patsome (own ball) and skips 7–18 (foursomes)', () => {
    expect(
      friendWorthyMoments([hole(6, 2, 4), hole(7, 2, 4), hole(18, 1, 3)], 'patsome'),
    ).toEqual([{ kind: 'eagle', holeNumber: 6 }]);
  });

  it('counts fourball: every player plays their own ball', () => {
    expect(friendWorthyMoments([hole(4, 2, 4)], 'fourball_matchplay')).toEqual([
      { kind: 'eagle', holeNumber: 4 },
    ]);
  });
});

// The owner's rule (11.11): friends always, the league's players too in a
// league round, one notice per person, never anyone from the game. A league
// player's notice links the league; everyone else's links Venner.
describe('achievementRecipients', () => {
  it('a regular game tells the player’s friends, linking Venner', () => {
    expect(
      achievementRecipients({
        playerId: 'ola',
        leagueMemberIds: null,
        friendIds: ['kari', 'per'],
        gamePlayerIds: ['ola'],
      }),
    ).toEqual([
      { userId: 'kari', inLeague: false },
      { userId: 'per', inLeague: false },
    ]);
  });

  it('never tells a friend who played the same game', () => {
    expect(
      achievementRecipients({
        playerId: 'ola',
        leagueMemberIds: null,
        friendIds: ['kari', 'per'],
        gamePlayerIds: ['ola', 'per'],
      }),
    ).toEqual([{ userId: 'kari', inLeague: false }]);
  });

  it('a league round tells friends outside the league and every other league player', () => {
    expect(
      achievementRecipients({
        playerId: 'ola',
        leagueMemberIds: ['ola', 'liv', 'per', 'kari'],
        friendIds: ['nils', 'per'],
        gamePlayerIds: ['ola', 'liv'],
      }),
    ).toEqual([
      // A friend outside the league is told, with the Venner link.
      { userId: 'nils', inLeague: false },
      // A friend in the league is told once, with the league link.
      { userId: 'per', inLeague: true },
      // A league player who is not a friend is told too.
      { userId: 'kari', inLeague: true },
    ]);
  });

  it('never tells the player themselves, and each person once', () => {
    expect(
      achievementRecipients({
        playerId: 'ola',
        leagueMemberIds: ['ola', 'kari'],
        friendIds: ['ola', 'kari', 'kari'],
        gamePlayerIds: [],
      }),
    ).toEqual([{ userId: 'kari', inLeague: true }]);
  });

  it('nobody to tell gives an empty list', () => {
    expect(
      achievementRecipients({
        playerId: 'ola',
        leagueMemberIds: ['ola'],
        friendIds: [],
        gamePlayerIds: ['ola'],
      }),
    ).toEqual([]);
  });
});

describe('rareShotMoments (#2894: what is told to everyone)', () => {
  it('hole-in-one and albatross, never eagle (the owner\'s answer 1)', () => {
    expect(
      rareShotMoments([hole(4, 2, 4), hole(7, 1, 3), hole(9, 2, 5)], { mode: 'stableford', derived: false }),
    ).toEqual([
      { kind: 'hole_in_one', holeNumber: 7 },
      { kind: 'albatross', holeNumber: 9 },
    ]);
  });

  it('an eagle alone gives nothing', () => {
    expect(rareShotMoments([hole(4, 2, 4)], { mode: 'stableford', derived: false })).toEqual([]);
  });

  it('no game that does not count for birdies: scramble, foursomes, patsome, a derived game', () => {
    const ace = [hole(3, 1, 3)];
    expect(rareShotMoments(ace, { mode: 'texas_scramble', derived: false })).toEqual([]);
    expect(rareShotMoments(ace, { mode: 'foursomes_matchplay', derived: false })).toEqual([]);
    // Patsome plays its own ball on holes 1–6, but the game is a team card from
    // hole 7 and the board leaves the whole game out; so does this.
    expect(rareShotMoments(ace, { mode: 'patsome', derived: false })).toEqual([]);
    expect(rareShotMoments(ace, { mode: 'stableford', derived: true })).toEqual([]);
  });

  // One home for which shots count: the notice to everyone and Æreslista give the
  // same shots for the same round (the contract's first standpoint).
  it.each<GameMode>(['stableford', 'solo_strokeplay', 'texas_scramble', 'foursomes_matchplay', 'patsome'])(
    'agrees with the Æreslista tally for %s',
    (mode) => {
      const holes = [hole(3, 1, 3), hole(4, 2, 4), hole(9, 2, 5), hole(12, 1, 4), hole(15, 3, 4)];
      const fromNotice = rareShotMoments(holes, { mode, derived: false }).map((m) => `${m.kind}:${m.holeNumber}`);
      const par = new Map(holes.map((h) => [h.holeNumber, h.par]));
      const fromList = tallyRareMoments({
        games: [{ id: 'g', gameMode: mode, courseId: 'c', derived: false, courseName: 'Bogstad', playedOn: '2026-11-28' }],
        players: [{ gameId: 'g', userId: 'u', teeGender: 'mens', withdrawn: false, isGuest: false }],
        scores: holes.map((h) => ({ game_id: 'g', user_id: 'u', hole_number: h.holeNumber, strokes: h.strokes })),
        courseHolesByCourse: new Map([
          [
            'c',
            new Map(
              [...par].map(([n, p]) => [
                n,
                { hole_number: n, par_mens: p, par_ladies: p, par_juniors: p, stroke_index: n },
              ]),
            ),
          ],
        ]),
      })
        .filter((m) => isAereslisteKind(m.kind))
        .map((m) => `${m.kind}:${m.hole}`)
        .sort((a, b) => Number(a.split(':')[1]) - Number(b.split(':')[1]));
      expect(fromNotice).toEqual(fromList);
    },
  );
});

describe('rareShotMoments and Æreslista on a ladies tee (#2894)', () => {
  // The two read par from the same course row by the player's tee: hole 9 is a
  // par 4 from the men's tee and a par 5 from the ladies', so 2 strokes is an
  // eagle for one and an albatross for the other.
  it('a ladies-tee albatross is told and listed; the same strokes from the men\'s tee are neither', () => {
    const rows = new Map([
      [3, { hole_number: 3, par_mens: 3, par_ladies: 3, par_juniors: 3, stroke_index: 3 }],
      [9, { hole_number: 9, par_mens: 4, par_ladies: 5, par_juniors: 5, stroke_index: 9 }],
    ]);
    const strokes = new Map([
      [3, 2],
      [9, 2],
    ]);
    for (const gender of ['ladies', 'mens'] as const) {
      const holes = [...rows.values()].map((r) => ({
        holeNumber: r.hole_number,
        strokes: strokes.get(r.hole_number)!,
        par: parForGender(r, gender),
      }));
      const fromNotice = rareShotMoments(holes, { mode: 'stableford', derived: false }).map(
        (m) => `${m.kind}:${m.holeNumber}`,
      );
      const fromList = tallyRareMoments({
        games: [{ id: 'g', gameMode: 'stableford', courseId: 'c', derived: false, courseName: 'Bogstad', playedOn: '2026-11-28' }],
        players: [{ gameId: 'g', userId: 'u', teeGender: gender, withdrawn: false, isGuest: false }],
        scores: [...strokes].map(([n, st]) => ({ game_id: 'g', user_id: 'u', hole_number: n, strokes: st })),
        courseHolesByCourse: new Map([['c', rows]]),
      })
        .filter((m) => isAereslisteKind(m.kind))
        .map((m) => `${m.kind}:${m.hole}`);
      expect(fromNotice).toEqual(fromList);
      expect(fromNotice).toEqual(gender === 'ladies' ? ['albatross:9'] : []);
    }
  });
});

describe('rareShotRecipients (#2894: who is told)', () => {
  const base = {
    playerId: 'ola',
    everyoneIds: ['ola', 'kari', 'per', 'liv', 'nils', 'sara'],
    gamePlayerIds: ['ola', 'kari'],
    friendRecipientIds: ['per'],
    blockedIds: new Set<string>(),
  };

  it('everyone but the player, the game and those who get friend_achievement', () => {
    expect(rareShotRecipients(base)).toEqual(['liv', 'nils', 'sara']);
  });

  it('nobody with a block with the player, either way (#3019)', () => {
    expect(rareShotRecipients({ ...base, blockedIds: new Set(['nils']) })).toEqual(['liv', 'sara']);
  });

  it('each person once, also when the list holds them twice', () => {
    expect(rareShotRecipients({ ...base, everyoneIds: ['liv', 'liv', 'sara'] })).toEqual(['liv', 'sara']);
  });

  it('a withdrawn player on the roster is not told either', () => {
    expect(rareShotRecipients({ ...base, gamePlayerIds: ['ola', 'kari', 'sara'] })).toEqual(['liv', 'nils']);
  });

  it('nobody left gives an empty list', () => {
    expect(rareShotRecipients({ ...base, everyoneIds: ['ola', 'kari', 'per'] })).toEqual([]);
  });
});
