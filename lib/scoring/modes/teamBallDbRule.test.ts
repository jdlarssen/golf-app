/**
 * Trap #4 agreement test (AGENTS.md): which holes a team shares a ball on has
 * two homes, `modeCollapsesToTeamCard` here and `team_shares_ball_on_hole` in
 * the database (0279), which locks the team's strokes when one has delivered.
 * A new shared-ball format in one of them and not the other goes red.
 *
 * What the database does with the rule is proven in
 * `supabase/tests/team_card_locked_when_one_delivers_test.sql`.
 */
import { describe, expect, it } from 'vitest';
import { lastMigrationMatch } from '@/lib/__tests__/migrationCheck';
import { MODE_LABELS, cardModeOf, modeCollapsesToTeamCard, teamBallOnHole, type GameMode } from './types';

const GAME_MODES = Object.keys(MODE_LABELS) as GameMode[];
const HOLES = Array.from({ length: 18 }, (_, i) => i + 1);
const slugs = (list: string) => [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();

const body = lastMigrationMatch(/function public\.team_shares_ball_on_hole\([\s\S]*?\$function\$([\s\S]*?)\$function\$/i)
  .match[1];

describe('shared-ball holes: the database and modeCollapsesToTeamCard agree', () => {
  // The tests below read one branch each, so a branch they do not know fails here.
  it('the database has these branches and no others', () => {
    const sql = body.replace(/--.*$/gm, '').replace(/\s+/g, ' ');
    const conditions = [...sql.matchAll(/\bwhen (.*?) then\b/g)].map((m) => m[1]!.replace(/ in \([^)]*\)/g, ' in (…)'));

    expect(conditions).toEqual([
      'p_mode in (…)',
      "p_mode = 'patsome'",
      "p_mode = 'solo_strokeplay'",
      "jsonb_typeof(p_mode_config -> 'team_ball') = 'array'",
      "jsonb_typeof(s.stretch -> 'from') = 'number' and jsonb_typeof(s.stretch -> 'to') = 'number' and s.stretch ->> 'format' in (…)",
    ]);
    expect([...sql.matchAll(/\belse (\S+)/g)].map((m) => m[1])).toEqual(["'[]'::jsonb", 'false', 'false']);
    expect(sql.match(/p_mode\b/g)).toHaveLength(3);
  });

  it('on the formats that share every hole', () => {
    const inSql = slugs(body.match(/when p_mode in \(([\s\S]*?)\) then true/)?.[1] ?? '');
    const inTs = GAME_MODES.filter((mode) => HOLES.every((hole) => modeCollapsesToTeamCard(mode, hole)));

    expect(inTs.length).toBeGreaterThan(0);
    expect(inSql).toEqual([...inTs].sort());
  });

  it('on the only format that shares some holes', () => {
    const some = GAME_MODES.filter(
      (mode) =>
        HOLES.some((hole) => modeCollapsesToTeamCard(mode, hole)) &&
        !HOLES.every((hole) => modeCollapsesToTeamCard(mode, hole)),
    );
    const first = HOLES.find((hole) => modeCollapsesToTeamCard('patsome', hole));

    expect(some).toEqual(['patsome']);
    expect(body).toContain(`when p_mode = 'patsome' then p_hole >= ${first}`);
  });

  it('on the formats a stretch of a round card can have', () => {
    const inSql = slugs(body.match(/->> 'format' in \(([^)]*)\)/)?.[1] ?? '');
    const inTs = GAME_MODES.filter(
      (format) => teamBallOnHole(cardModeOf('solo_strokeplay', { team_ball: [{ from: 1, to: 9, format }] }), 1) !== null,
    );

    expect(inTs.length).toBeGreaterThan(0);
    expect(inSql).toEqual([...inTs].sort());
  });
});
