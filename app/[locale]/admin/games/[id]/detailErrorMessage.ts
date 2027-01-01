import { getTranslations } from 'next-intl/server';
import { shownRosterError } from '@/lib/games/rosterErrorCodes';
import { startErrorMessageArgs } from '@/lib/games/startErrorMessage';

/**
 * The sentence for the page's `?error=` code, or `undefined` for none. The codes
 * the roster actions send have theirs with the roster page (#3199).
 */
export async function detailErrorMessage({
  code,
  mode,
  count,
  team,
  gameStatus,
  pendingList,
}: {
  code: string | undefined;
  mode: string | undefined;
  count: string | undefined;
  /** For `team_has_strokes`: the team whose strokes stop the move. */
  team: string | undefined;
  gameStatus: string;
  pendingList: () => Promise<string>;
}): Promise<string | undefined> {
  if (!code) return undefined;
  const tErrors = await getTranslations('admin.game.errors');
  // #969 / #2071: rotation_player_count picks a format-specific message and
  // passes the live active count. The rule's home is startErrorMessageArgs
  // (#2202), shared with the game page.
  const args = startErrorMessageArgs({ code, mode, count });
  const key = args.key as Parameters<typeof tErrors>[0];
  // #3199: this page's own `not_active` is about ending the round. A refused
  // withdrawal, approval or reopening sends the same code, and the roster page's
  // sentence is true for all of them.
  if (code !== 'not_active' && tErrors.has(key)) {
    const list = code === 'pending_players' ? await pendingList() : '';
    return tErrors(key, { ...args.values, list, team: Number(team ?? 0) });
  }
  const rosterCode = shownRosterError(code, gameStatus);
  const tRoster = await getTranslations('game.players.errorMessages');
  return rosterCode && tRoster(rosterCode, { email: '', max: '', name: '' });
}
