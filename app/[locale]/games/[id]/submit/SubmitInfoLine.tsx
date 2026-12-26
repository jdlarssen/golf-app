import { Fragment, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { flightIsGroup, playsWithoutTeam } from '@/lib/games/teamScope';
import { isStablefordFamily, type GameMode } from '@/lib/scoring/modes/types';

/**
 * «Lag 1 · Flight 2 · CH 18» above the scorecard: each part only when the player
 * has it (#3199). A singles match has a side each and no team, in a cup too.
 */
export function SubmitInfoLine({
  game,
  teamNumber,
  flightNumber,
  handicap,
}: {
  game: { game_mode: GameMode; mode_config: unknown; is_round_card?: boolean };
  teamNumber: number | null;
  flightNumber: number | null;
  handicap: string;
}) {
  const t = useTranslations('game.submit');
  const alone = playsWithoutTeam(game);
  const parts: [string, ReactNode][] = [];
  if (!alone && game.game_mode !== 'singles_matchplay' && teamNumber !== null) {
    parts.push([t('teamInfo'), teamNumber]);
  }
  if (alone && isStablefordFamily(game.game_mode)) {
    parts.push([t('soloInfo'), null]);
  } else if (flightNumber !== null && flightIsGroup(game)) {
    parts.push([t('flightInfo'), flightNumber]);
  }
  parts.push([t('chInfo'), handicap]);

  return (
    <p className="text-xs text-muted mt-1" data-testid="submit-info-line">
      {parts.map(([label, value], i) => (
        <Fragment key={label}>
          {i > 0 && ' · '}
          {label}
          {value !== null && <span className="score-num">{value}</span>}
        </Fragment>
      ))}
    </p>
  );
}
