/**
 * Trap #4 agreement test (AGENTS.md): the DB CHECKs on a game's holes (0274)
 * and their TS mirrors must stay in sync.
 *
 *  - `games_hole_range_modes`: which modes may count fewer than 18 holes, the
 *    matchplay duel formats plus best_ball (D11) ↔ `supportsHoleSegment`.
 *  - `games_hole_segment_valid`: the names `hole_segment` can hold.
 *  - `games_hole_segment_matches_range`: which holes each name means ↔
 *    `segmentForRange` / `rangeForSegment`.
 *
 * The mode universe is extracted from the games_game_mode_check constraint in
 * 0111 (same technique as lib/formats/gameModeDbCheck.test.ts), so a future
 * format that lands in 0111 without a decision on hole-range support fails
 * here and forces all layers to agree in the same commit.
 */

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { segmentForRange } from '../holeSegment';
import { supportsHoleSegment } from './types';
import type { GameMode } from './types';

const MIGRATIONS_DIR = path.resolve(__dirname, '../../../supabase/migrations');
const HOLES_MIGRATION = '0274_games_hole_range_round_card_match_points.sql';

const read = (file: string) => fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8');

function extractQuotedValues(sql: string): Set<string> {
  const values = new Set<string>();
  for (const m of sql.matchAll(/'([a-z_0-9]+)'/g)) {
    values.add(m[1]);
  }
  return values;
}

/** The body of a `add constraint <name> check (…)`. */
function extractCheck(file: string, name: string): string {
  const block = read(file).match(
    new RegExp(`add constraint ${name} check \\(([\\s\\S]*?)\\n  \\);`, 'i'),
  );
  if (!block) throw new Error(`Could not find ${name} in ${file}`);
  return block[1];
}

/** All valid game_mode slugs, from games_game_mode_check in 0111. */
function extractModeUniverse(): Set<string> {
  const block = read('0111_games_game_mode_validity.sql').match(
    /add constraint games_game_mode_check check \(\s*game_mode in \(([\s\S]*?)\)\s*\)/i,
  );
  if (!block) throw new Error('Could not find games_game_mode_check constraint in 0111');
  return extractQuotedValues(block[1]);
}

/** Modes allowed on fewer than 18 holes, from games_hole_range_modes. */
function extractRangeModes(): Set<string> {
  const inList = extractCheck(HOLES_MIGRATION, 'games_hole_range_modes').match(
    /game_mode in \(([\s\S]*?)\)/i,
  );
  if (!inList) throw new Error('Could not find the game_mode list in games_hole_range_modes');
  return extractQuotedValues(inList[1]);
}

/** The CASE of games_hole_segment_matches_range as a function of the holes. */
function extractSegmentCase(): (from: number, to: number) => string {
  const body = extractCheck(HOLES_MIGRATION, 'games_hole_segment_matches_range');
  const named = [
    ...body.matchAll(/when hole_from = (\d+) and hole_to = (\d+) then '([a-z0-9]+)'/g),
  ].map((m) => ({ from: Number(m[1]), to: Number(m[2]), name: m[3] }));
  const other = body.match(/else '([a-z0-9]+)'/);
  if (named.length !== 3 || !other) throw new Error('Unexpected games_hole_segment_matches_range');
  return (from, to) => named.find((n) => n.from === from && n.to === to)?.name ?? other[1];
}

describe('games_hole_range_modes ↔ supportsHoleSegment (trap #4)', () => {
  const universe = [...extractModeUniverse()] as GameMode[];
  const rangeModes = extractRangeModes();

  it('sanity: mode universe from 0111 is complete enough to exercise the boundary', () => {
    expect(universe.length).toBeGreaterThanOrEqual(20);
    expect(universe).toContain('singles_matchplay');
    expect(universe).toContain('stableford');
  });

  it.each(universe)('the DB and supportsHoleSegment agree for mode: %s', (mode) => {
    expect(
      rangeModes.has(mode),
      `games_hole_range_modes (${HOLES_MIGRATION}) and supportsHoleSegment disagree for '${mode}'. ` +
        'Update both the CHECK constraint and the predicate in the same commit.',
    ).toBe(supportsHoleSegment(mode));
  });

  it('every mode in the CHECK is a valid game_mode per 0111 (no phantom slugs)', () => {
    const phantom = [...rangeModes].filter((m) => !universe.includes(m as GameMode));
    expect(phantom).toEqual([]);
  });
});

describe('games.hole_segment ↔ segmentForRange (trap #4)', () => {
  const nameOf = extractSegmentCase();
  const stretches = Array.from({ length: 18 }, (_, i) => i + 1).flatMap((from) =>
    Array.from({ length: 19 - from }, (_, i) => ({ from, to: from + i })),
  );

  it('names every one of the 171 stretches the way the CHECK does', () => {
    expect(stretches).toHaveLength(171);
    for (const range of stretches) {
      expect(segmentForRange(range), `${range.from}-${range.to}`).toBe(nameOf(range.from, range.to));
    }
  });

  it('writes only names games_hole_segment_valid allows, and uses them all', () => {
    const allowed = extractQuotedValues(extractCheck(HOLES_MIGRATION, 'games_hole_segment_valid'));
    expect(new Set(stretches.map(segmentForRange))).toEqual(allowed);
  });
});
