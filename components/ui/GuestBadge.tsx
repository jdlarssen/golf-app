import { useTranslations } from 'next-intl';

/**
 * «Gjest»-chip (#1009) — markerer skygge-brukere (users.is_guest) på de
 * arrangør-synlige roster-/spillere-flatene. Vises IKKE på leaderboard/podium
 * (kontrakt-beslutning 4: gjesten deltar som vanlig spiller der). Samme
 * dempede pill-stil som UnconfirmedBadge. `size="row"` er brikken artboardene
 * tegner etter et navn på 16 px (#3174, føringslenkens side).
 */
export function GuestBadge({
  className,
  size = 'default',
}: {
  className?: string;
  size?: 'default' | 'row';
}) {
  const t = useTranslations('common');
  return (
    <span
      data-testid="guest-badge"
      className={`inline-block rounded-full border font-sans font-semibold ${
        size === 'row' ? 'px-2 py-px text-xs' : 'px-[7px] py-[3px] text-[11px]'
      } ${className ?? ''}`}
      style={{
        borderColor: 'var(--border)',
        background: size === 'row' ? 'var(--surface)' : 'transparent',
        color: 'var(--text-muted)',
      }}
    >
      {t('guestBadge')}
    </span>
  );
}
