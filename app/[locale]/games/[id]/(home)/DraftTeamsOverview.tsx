import { teamDisplayName, type TeamNames } from '@/lib/games/teamNames';
import { getTranslations } from 'next-intl/server';
import { firstName } from '@/lib/firstName';
import { nameInitials } from '@/lib/names/initials';
import { getGameContext } from './gameContext';

type DraftRosterRow = {
  user_id: string;
  team_number: number;
  users: {
    // name is null until the invitee completes their profile — see
    // migration 0014. Draft games can carry pending placeholders; they are
    // shown as «Invitert spiller», never by e-post (#435, #2207).
    name: string | null;
  } | null;
};

export async function DraftTeamsOverview({
  gameId,
  currentUserId,
  isMatchplay,
  teamNames,
}: {
  gameId: string;
  currentUserId: string;
  /** #1880: matchplay groups are sides in the duel, not teams. */
  isMatchplay: boolean;
  /** #2479: the teams' names (games.team_names); a team without one is «Lag N». */
  teamNames?: TeamNames;
}) {
  const { supabase } = await getGameContext();
  const { data: rows } = await supabase
    .from('game_players')
    .select(
      'user_id, team_number, users!game_players_user_id_fkey(name)',
    )
    .eq('game_id', gameId)
    .order('team_number')
    .order('user_id')
    .returns<DraftRosterRow[]>();

  const players = rows ?? [];

  const tHome = await getTranslations('game.home');
  const tPlayers = await getTranslations('wizard.sections.players');
  if (players.length === 0) {
    return (
      <p className="text-sm text-muted text-center py-4">{tHome('playersComingSoon')}</p>
    );
  }

  // #2148: team formats can have up to 20 teams, so the numbers come from the
  // rows rather than a fixed list. Rows without a team are left out, as before.
  const teamsWithPlayers = [
    ...new Set(
      players
        .map((p) => p.team_number)
        .filter((n): n is number => typeof n === 'number'),
    ),
  ].sort((a, b) => a - b);

  return (
    <ul className="flex flex-col gap-3">
      {teamsWithPlayers.map((teamNum) => {
        const teamPlayers = players.filter((p) => p.team_number === teamNum);
        // A matchplay side outside {1, 2} is stale data: list the players
        // without a heading rather than calling them a «Lag».
        const heading = !isMatchplay
          ? teamDisplayName(teamNames, teamNum, (n) => tHome('teamLabel2', { number: n }))
          : teamNum <= 2
            ? teamDisplayName(teamNames, teamNum, (n) => tHome('sideValue', { number: n }))
            : null;
        return (
          <li key={teamNum}>
            {heading && (
              <p
                className="text-xs text-muted font-semibold mb-1.5"
                data-testid={`draft-${isMatchplay ? 'side' : 'team'}-heading-${teamNum}`}
              >
                {heading}
              </p>
            )}
            <ul className="flex flex-col gap-1">
              {teamPlayers.map((p) => {
                const isCurrent = p.user_id === currentUserId;
                // Pending invitees (no profile yet) have a null name: the
                // neutral label, whole — firstName would cut it to «Invitert».
                const fullName = p.users?.name?.trim() || null;
                const displayName = fullName
                  ? (firstName(fullName) ?? fullName)
                  : p.users
                    ? tPlayers('pendingLabel')
                    : tHome('unknownPlayer');
                return (
                  <li
                    key={p.user_id}
                    className={`flex items-center gap-2 text-[13.5px] ${
                      isCurrent ? 'font-semibold' : ''
                    }`}
                  >
                    <span
                      className={`shrink-0 w-6 h-6 rounded-full grid place-items-center font-serif text-[11px] font-medium ${
                        isCurrent
                          ? 'bg-primary text-white dark:text-bg'
                          : 'bg-surface text-text border border-border'
                      }`}
                    >
                      {nameInitials(fullName)}
                    </span>
                    <span className="truncate">
                      {displayName}
                      {isCurrent && (
                        <span className="font-sans text-xs font-semibold text-accent-text ml-2">
                          {tHome('youLabel')}
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}
