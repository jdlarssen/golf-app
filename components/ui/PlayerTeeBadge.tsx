import { useTranslations } from 'next-intl';

/**
 * «Rød tee» (#3105) — marks a player who plays from another tee than the rest
 * of the round, on the organiser's roster surfaces (Sekretariatets spillside,
 * «Spillere»). Shown only for a player with their own tee
 * (`game_players.tee_box_id`); the caller owns that condition. The same muted
 * pill style as UnconfirmedBadge and GuestBadge.
 */
export function PlayerTeeBadge({ teeName, className }: { teeName: string; className?: string }) {
  const t = useTranslations('common');
  return (
    <span
      data-testid="player-tee-badge"
      className={`inline-block rounded-full border px-[7px] py-[3px] font-sans text-[11px] font-semibold ${className ?? ''}`}
      style={{
        borderColor: 'var(--border)',
        background: 'transparent',
        color: 'var(--text-muted)',
      }}
    >
      {t('playerTeeBadge', { tee: teeName })}
    </span>
  );
}
