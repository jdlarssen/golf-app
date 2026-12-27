import { describe, expect, it } from 'vitest';
import { rowsOn } from '@/lib/scoringLink/cardRows';
import type { LinkCard } from '@/lib/scoringLink/types';
import { teamDeliveredAt } from './teamDelivered';

// #3174: a team's strokes are locked once an active player on the team has
// delivered. The hole pages (web and app) ask `teamDeliveredAt`; the scoring
// link has only a yes or no per active player. The database rule is
// team_has_delivered (0279), tested in team_card_locked_when_one_delivers_test.sql.
const AT = '2026-12-25T10:00:00+00:00';
const open = { submitted_at: null, withdrawn_at: null };
const delivered = { submitted_at: AT, withdrawn_at: null };
const left = { submitted_at: AT, withdrawn_at: AT };

describe('a team is locked when an active player on it has delivered (#3174)', () => {
  it.each([
    ['nobody has delivered', [open, open], null],
    ['the first has', [delivered, open], AT],
    ['the second has', [open, delivered], AT],
    ['both have', [delivered, delivered], AT],
    ['only a player who withdrew has', [open, left], null],
  ])('%s', (_label, team, expected) => {
    expect(teamDeliveredAt(team)).toBe(expected);

    const active = team.filter((member) => member.withdrawn_at === null);
    const card: LinkCard = {
      id: 'g', cupName: 'Cup', group: null, teeOffAt: AT, timezone: 'Europe/Oslo', strokeIndexes: [],
      players: active.map((member, i) => ({
        id: `p${i}`, name: `P${i}`, isGuest: false, delivered: member.submitted_at !== null, pars: Array(18).fill(4), strokes: {},
      })),
      teams: [{ name: 'Furu', ownerId: 'p0', playerIds: active.map((_, i) => `p${i}`) }],
      holeGames: [['foursomes']],
    };
    expect(rowsOn(card, 1)[0]!.delivered).toBe(expected !== null);
  });
});
