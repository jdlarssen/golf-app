import { useTranslations } from 'next-intl';
import { isUnknownMiniCupSetup } from '@/lib/games/miniCup';

type Round = { game_mode: string; mode_config: unknown };

/** Under an active round on the home page: this build does not know how the minicup is set up (#3199). */
export function UnknownSetupNotice({ round }: { round: Round }) {
  const t = useTranslations('miniCup');
  if (!isUnknownMiniCupSetup(round.game_mode, round.mode_config)) return null;
  return (
    <p data-testid="unknown-setup" className="px-1 text-xs text-muted">
      {`${t('unknownSetupWeb')}. ${t('unknownSetupBody')}`}
    </p>
  );
}
