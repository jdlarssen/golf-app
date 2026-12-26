import { useTranslations } from 'next-intl';
import { cupStoresOneFlight } from '@/lib/games/teamScope';

type Props = { game: Parameters<typeof cupStoresOneFlight>[0]; flightNumber: number };

/** «Flight 2» in the player's info list; nothing in a cup round (#3199). */
export function FlightRow({ game, flightNumber }: Props) {
  const t = useTranslations('game.home');
  if (cupStoresOneFlight(game)) return null;
  return (
    <>
      <dt className="text-muted">{t('flightValueLabel')}</dt>
      <dd className="text-text text-right" data-testid="game-home-flight-value">
        {t('flightValue', { number: flightNumber })}
      </dd>
    </>
  );
}
