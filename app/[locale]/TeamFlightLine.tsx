import { useTranslations } from 'next-intl';
import { cupStoresOneFlight } from '@/lib/games/teamScope';

type Round = { teamNumber: number; flightNumber: number; tournament_id: string | null };

/** «Lag 1 · Flight 2» on a round's row on the home page; a cup round has only the team (#3199). */
export function TeamFlightLine({ round }: { round: Round }) {
  const t = useTranslations('home');
  const { teamNumber, flightNumber } = round;
  if (cupStoresOneFlight(round)) return t('teamOnly', { teamNumber });
  return t('teamFlight', { teamNumber, flightNumber });
}
