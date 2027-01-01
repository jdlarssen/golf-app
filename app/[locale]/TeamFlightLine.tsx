import { useTranslations } from 'next-intl';
import { GameRowMetaLine } from '@/components/games/GameRowCard';
import { isMatchplayMode } from '@/lib/games/matchplaySides';
import { cupStoresOneFlight, flightIsGroup, playsWithoutTeam } from '@/lib/games/teamScope';

/** Both numbers are empty for a player who is added or signs up before the start. */
type Round = Parameters<typeof flightIsGroup>[0] & { teamNumber: number | null; flightNumber: number | null };

/**
 * «Lag 2 · Flight 1» under a round on the home page (#3199): each part only when the
 * player has it, and no line without any. It follows the round's own page: the side in
 * a match, no team where each plays alone, and the team only in a cup.
 */
export function TeamFlightLine({ round }: { round: Round }) {
  const t = useTranslations('home');
  const tGame = useTranslations('game.home');
  const { teamNumber, flightNumber } = round;

  const text = () => {
    const team = teamNumber === null ? null : t('teamOnly', { teamNumber });
    if (cupStoresOneFlight(round)) return team;
    if (isMatchplayMode(round.game_mode)) {
      return teamNumber === 1 || teamNumber === 2 ? tGame('sideValue', { number: teamNumber }) : null;
    }
    const flight = flightNumber === null ? null : tGame('flightValue', { number: flightNumber });
    if (playsWithoutTeam(round)) return flightIsGroup(round) ? flight : null;
    if (teamNumber !== null && flightNumber !== null) return t('teamFlight', { teamNumber, flightNumber });
    return team ?? flight;
  };

  const line = text();
  return line === null ? null : <GameRowMetaLine>{line}</GameRowMetaLine>;
}
