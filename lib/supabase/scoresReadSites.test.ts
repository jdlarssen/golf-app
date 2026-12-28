import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * #1894: every `from('scores')` in app/, lib/ and native/app/src either pages
 * through `selectAllRows` / `selectAllRowsResult` or is listed below with the
 * filter that keeps it far under PostgREST's 1 000-row cap. So is every
 * `scores(…)` inside another table's select: nothing pages those rows, and the
 * cap counts them for each parent row (#3199). A new call site that
 * does neither turns this red: decide whether it can outgrow the cap, then page
 * it or list it here with its reason.
 */
const BOUNDED: Record<string, { count: number; reason: string }> = {
  'lib/games/getRoundScoresForGames.ts': {
    count: 1,
    reason: "one user_id's rows in the given games",
  },
  'lib/games/getActiveGameCardData.ts': {
    count: 1,
    reason: "the viewer's in-progress games, own and captain user_ids only",
  },
  'lib/league/markerReviewAccess.ts': {
    count: 1,
    reason: "#2661: one game, one card owner's rows (≤ 18) for the marker's page",
  },
  'lib/league/leagueCardAccess.ts': {
    count: 1,
    reason: "#2815: one game, one card owner's rows (≤ 18) for the card behind a table cell",
  },
  'lib/league/setFlightMarkerCore.ts': {
    count: 1,
    reason: "#2814: one game, one card owner's rows (≤ 18), checked for «unchanged since the marker kept it»",
  },
  'app/[locale]/admin/games/[id]/slett/page.tsx': {
    count: 1,
    reason: 'head: true count, no rows',
  },
  'lib/games/spawnWeeklyRepeat.ts': {
    count: 1,
    reason: '#2460: head: true count, no rows (did anyone enter a stroke?)',
  },
  'app/[locale]/games/[id]/slett/page.tsx': {
    count: 1,
    reason: 'head: true count, no rows',
  },
  'app/[locale]/games/[id]/submit/page.tsx': {
    count: 1,
    reason: 'one game, own and captain user_ids only',
  },
  'app/[locale]/games/[id]/(home)/PrimaryCta.tsx': {
    count: 1,
    reason: 'one game, own and captain user_ids only',
  },
  'app/[locale]/games/[id]/approve/page.tsx': {
    count: 1,
    reason: 'one game, the at most 3 players awaiting my approval',
  },
  'app/[locale]/games/[id]/holes/[holeNumber]/holePageData.ts': {
    count: 3,
    reason:
      'one hole of the roster (≤ 1 row per player); own/captain ids; sibling own/captain ids',
  },
  'app/[locale]/games/[id]/scorecard/page.tsx': {
    count: 1,
    reason: "layout.scoreUserIds: the viewer's own flight or team columns",
  },
  'lib/scoringLink/readLink.ts': {
    count: 1,
    reason: "#3174: one round card, a group's rows (≤ 18 per player, at most four players)",
  },
  'lib/knockout/readKnockout.ts': {
    count: 1,
    reason: '#3199: inside its game: one ball, at most 72 rows (four players, 18 holes), 100 balls per question',
  },
  'lib/notifications/organizerNotices.ts': {
    count: 1,
    reason: 'one row: the newest score of one game, order desc + limit(1) (#2203 stale sweep)',
  },
  'lib/sync/syncWorker.ts': {
    count: 1,
    reason: 'one row: eq game_id + user_id + hole_number, maybeSingle (#2211 locked-refusal settle, K11-1 future-clock restamp)',
  },
  'native/app/src/data/syncWorker.ts': {
    count: 1,
    reason: 'one row: eq game_id + user_id + hole_number, maybeSingle (#2211 locked-refusal settle, K11-1 future-clock restamp)',
  },
};

const ROOT = join(__dirname, '..', '..');
const DIRS = ['app', 'lib', 'native/app/src'];
const SCORES_FROM = /from\(\s*['"]scores['"]\s*\)/g;
/** `scores(user_id)`, `scores!scores_game_id_fkey(…)`, `alias:scores(…)` in a select string. */
const SCORES_EMBED = /\bscores(?:!\w+)*\(/g;
/** How far above `.from('scores')` the paging call may open. */
const PAGED_LOOKBACK_LINES = 4;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'node_modules' || entry.name === 'testing' ? [] : sourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

/** Unpaged `from('scores')` and embedded `scores(…)` occurrences per repo-relative file. */
function unpagedScoresReads(sources: Record<string, string>): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [file, text] of Object.entries(sources)) {
    const lines = text.split('\n');
    const embeds = text.match(SCORES_EMBED)?.length ?? 0;
    if (embeds > 0) result[file] = embeds;
    lines.forEach((line, i) => {
      if (!SCORES_FROM.test(line)) return;
      SCORES_FROM.lastIndex = 0;
      const above = lines.slice(Math.max(0, i - PAGED_LOOKBACK_LINES), i).join('\n');
      if (/selectAllRows(Result)?\(/.test(above)) return;
      result[file] = (result[file] ?? 0) + 1;
    });
    SCORES_FROM.lastIndex = 0;
  }
  return result;
}

function repoSources(): Record<string, string> {
  return Object.fromEntries(
    DIRS.flatMap((dir) => sourceFiles(join(ROOT, dir))).map((path) => [
      relative(ROOT, path),
      readFileSync(path, 'utf8'),
    ]),
  );
}

describe('scores reads past the row cap (#1894)', () => {
  it('pages every unbounded scores read; the rest are listed with a reason', () => {
    const expected = Object.fromEntries(
      Object.entries(BOUNDED).map(([file, { count }]) => [file, count]),
    );

    expect(unpagedScoresReads(repoSources())).toEqual(expected);
  });

  it('counts a read as paged only when selectAllRows opens right above it', () => {
    expect(
      unpagedScoresReads({
        'paged.ts': "selectAllRowsResult(\n  (from, to) =>\n    db\n      .from('scores')",
        'bare.ts': "const { data } = await db\n  .from('scores')\n  .select('*');",
        'far.ts': "selectAllRows(\n\n\n\n\n  db.from('scores')",
      }),
    ).toEqual({ 'bare.ts': 1, 'far.ts': 1 });
  });

  it('counts strokes read inside another select, also when the parent rows are paged', () => {
    expect(
      unpagedScoresReads({
        'embed.ts': "db.from('games').select('id, scores(user_id, strokes)')",
        'hinted.ts': "db.from('games').select(`id, cards:scores!scores_game_id_fkey(${SCORES_SELECT})`)",
        'paged.ts': "selectAllRows((from, to) =>\n  db.from('games').select('id, scores(strokes)').range(from, to)",
        'both.ts': "db.from('scores')\ndb.from('games').select('scores(strokes)')",
        'none.ts': "db.from('games').select('id') // no scores (yet)",
      }),
    ).toEqual({ 'embed.ts': 1, 'hinted.ts': 1, 'paged.ts': 1, 'both.ts': 2 });
  });
});
