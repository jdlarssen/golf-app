import { useTranslations } from 'next-intl';
import { canEnterStrokes, isUnknownMiniCupSetup } from '@/lib/games/miniCup';
import { isUnknownMixedRoundSetup } from '@/lib/games/mixedRound';

type Round = {
  status: string;
  game_mode: string;
  mode_config: unknown;
  /** The reader's own card. */
  submitted_at: string | null;
  withdrawn_at: string | null;
};

/**
 * Under an active round on the home page: this build does not know how
 * the minicup (#3199) or Byttelag (#3209) is set up. Byttelag takes no strokes then.
 */
export function UnknownSetupNotice({ round }: { round: Round }) {
  const t = useTranslations('miniCup');
  const cup = isUnknownMiniCupSetup(round.game_mode, round.mode_config);
  if (!cup && !isUnknownMixedRoundSetup(round.game_mode, round.mode_config)) return null;
  return (
    <p data-testid="unknown-setup" className="px-1 text-xs text-muted">
      {`${t('unknownSetupWeb')}.${cup && canEnterStrokes(round.status, round) ? ` ${t('unknownSetupBody')}` : ''}`}
    </p>
  );
}
