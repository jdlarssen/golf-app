'use client';

// De små, ikke-interaktive notisene rundt score-lista på hull-flaten
// (#1716 — ren flytting ut av `HoleClient`). Hver av dem rendrer ingenting
// når vilkåret ikke er oppfylt, akkurat som `&&`-gatene de erstattet.

import type { JSX } from 'react';
import { useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { SmartLink } from '@/components/ui/SmartLink';
import type { LocalSaveAction } from './useLocalScoreSave';

/**
 * WD-banner: vises øverst i score-lista når innlogget spiller er
 * trukket (#386). Lenker til game-home for angre-knapp — bare når spilleren
 * trakk seg selv (#2358). Et trekk arrangøren satte, er arrangørens å angre,
 * og game-home har ingen knapp for det. Det samme gjelder et format der trekket
 * ikke kan angres (#2752, `canUndo`).
 */
export function WithdrawnBanner({
  withdrawn,
  selfWithdrawn,
  canUndo,
  gameId,
}: {
  withdrawn: boolean;
  selfWithdrawn: boolean;
  canUndo: boolean;
  gameId: string;
}): JSX.Element | null {
  const t = useTranslations('holes');
  if (!withdrawn) return null;
  return (
    <div
      data-testid="withdrawn-banner"
      style={{
        margin: '0 14px 8px',
        padding: '10px 14px',
        borderRadius: 12,
        border: '1px solid var(--danger)',
        background: 'var(--danger-soft, color-mix(in srgb, var(--danger) 10%, transparent))',
        fontFamily: 'var(--font-sans)',
        fontSize: 13,
        fontWeight: 500,
        color: 'var(--text)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
      }}
    >
      <span>
        {selfWithdrawn ? t('banners.withdrawn') : t('banners.withdrawnByOrganiser')}
      </span>
      {selfWithdrawn && canUndo && (
        <SmartLink
          href={`/games/${gameId}`}
          data-testid="withdrawn-undo-link"
          className="tap-extend"
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: 'var(--text)',
            textDecoration: 'underline',
            textUnderlineOffset: 2,
            whiteSpace: 'nowrap',
            // Draws 18px tall, hits 44px (#2240). Up it stops at the banner's
            // top edge (the hole hero sits right above); down it uses the
            // banner padding and the 8px margin before the score cards.
            ['--tap-extend' as string]: '-11px -8px -15px',
          }}
        >
          {t('banners.withdrawnUndo')}
        </SmartLink>
      )}
    </div>
  );
}

/**
 * Nettleseren fikk ikke lagret et trykk. Samme setninger som appen
 * (`LOCAL_SAVE_FAILED`), og banneret står til neste skriving som går gjennom.
 */
export function SaveFailedBanner({
  action,
}: {
  action: LocalSaveAction | null;
}): JSX.Element | null {
  const t = useTranslations('holes');
  if (action == null) return null;
  return (
    <div style={{ margin: '0 14px 8px' }}>
      <Banner tone="error" testId="hole-save-error">
        {t(`saveFailed.${action}`)}
      </Banner>
    </div>
  );
}

/**
 * #1058: passiv påminnelse om at flight-kamerater ikke har tastet
 * scoren sin på dette hullet — CTA-en gater ikke lenger på dette (kun
 * på mitt eget/lagets kort), så dette er den eneste nudge-en som er
 * igjen for å fylle inn for en passiv medspiller. Vises i alle
 * moduser med flere kort, inkl. matchplay/skins/wolf der en manglende
 * motstander-score lar hullet stå uavgjort på leaderboardet.
 */
export function MissingFlightScoresHint({
  count,
}: {
  count: number;
}): JSX.Element | null {
  const t = useTranslations('holes');
  if (count <= 0) return null;
  return (
    <div
      data-testid="missing-flight-scores-hint"
      style={{
        textAlign: 'center',
        marginTop: -4,
        marginBottom: 6,
        fontFamily: 'var(--font-sans)',
        fontSize: 11.5,
        color: 'var(--text-muted)',
      }}
    >
      {t('entry.missingFlightScores', { count })}
    </div>
  );
}
