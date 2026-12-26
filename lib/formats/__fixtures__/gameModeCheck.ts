import fs from 'fs';
import path from 'path';

const MIGRATIONS_DIR = path.resolve(__dirname, '../../../supabase/migrations');

const CHECK =
  /add constraint games_game_mode_check check \(\s*game_mode in \(([\s\S]*?)\)\s*\)/i;

/**
 * The modes `games.game_mode` accepts, read from the newest migration that
 * defines `games_game_mode_check` (0111, 0281, then 0284). A later one replaces the
 * whole list, so an older file never answers.
 */
export function gameModeCheckSlugs(): { file: string; slugs: Set<string> } {
  const files = fs.readdirSync(MIGRATIONS_DIR).sort().reverse();
  for (const file of files) {
    const list = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8').match(CHECK);
    if (list) {
      return { file, slugs: new Set([...list[1].matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1])) };
    }
  }
  throw new Error('No migration defines games_game_mode_check');
}
