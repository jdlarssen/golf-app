'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { isTeeStartersHole, teeStarterToStore } from '@/lib/games/foursomesTeeOrder';
import { setFoursomesTeeStarter } from '../../foursomesActions';

/**
 * Banner som vises på matchens første hull i en foursomes-match når sidens tee-starter
 * ikke er valgt ennå. Flighten klikker på navnet til den som teer ut først,
 * og svaret driver hint-chipen på hvert hull deretter. Det som lagres, er hvem
 * som har oddetallshullene (`teeStarterToStore`).
 *
 * Authz og lagring i `setFoursomesTeeStarter`-server-actionen.
 */
export function FoursomesTeeStarterBanner({
  gameId,
  sideNumber,
  holeNumber,
  options,
}: {
  gameId: string;
  sideNumber: 1 | 2;
  /** Matchens første hull, som spørsmålet nevner. */
  holeNumber: number;
  /**
   * Begge partnere på siden. Etiketten viser fornavn.
   */
  options: { userId: string; displayName: string }[];
}) {
  const t = useTranslations('holes.foursomes');
  const [isPending, startTransition] = useTransition();
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handlePick(userId: string) {
    setError(null);
    setPendingUserId(userId);
    startTransition(async () => {
      try {
        const res = await setFoursomesTeeStarter(
          gameId,
          sideNumber,
          teeStarterToStore(userId, holeNumber, options.map((o) => o.userId)),
        );
        if (!res.ok) {
          const errKey = (res.error === 'unauthenticated' || res.error === 'wrong_side')
            ? res.error
            : 'unknown';
          setError(t(`teeStarterErrors.${errKey}` as Parameters<typeof t>[0]));
        }
      } finally {
        setPendingUserId(null);
      }
    });
  }

  return (
    <div
      data-testid="foursomes-tee-starter-banner"
      className="mb-3 rounded-xl border border-border bg-bg/60 px-4 py-3"
    >
      <p className="mb-2 font-serif text-sm text-text">
        {t('teeStarterQuestion', { hole: holeNumber })}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {options.map((o) => (
          <Button
            key={o.userId}
            type="button"
            variant="secondary"
            onClick={() => handlePick(o.userId)}
            pending={pendingUserId === o.userId}
            disabled={isPending}
            pendingLabel={t('teeStarterSelectPending')}
          >
            {o.displayName}
          </Button>
        ))}
      </div>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </div>
  );
}

/**
 * Hint-chip som vises per hull etter at tee-starter er valgt. Viser hvilken
 * partner som teer på det gjeldende hullet: den lagrede på oddetallshullene,
 * makkeren på de andre.
 *
 * Foursomes-tradisjon: tee-rotasjonen er fast hele runden, så valget på det
 * første hullet driver hintet på alle hull (`lib/games/foursomesTeeOrder.ts`).
 * Hintet er ren UI — Tørny validerer ikke faktiske slag.
 */
export function FoursomesTeeHint({
  holeNumber,
  teeStarterUserId,
  partners,
}: {
  holeNumber: number;
  teeStarterUserId: string;
  partners: { userId: string; displayName: string }[];
}) {
  const t = useTranslations('holes.foursomes');
  const targetId = isTeeStartersHole(holeNumber)
    ? teeStarterUserId
    : partners.find((p) => p.userId !== teeStarterUserId)?.userId ??
      teeStarterUserId;
  const target = partners.find((p) => p.userId === targetId);
  if (!target) return null;

  return (
    <p data-testid="foursomes-tee-hint" className="mb-2 text-center text-xs text-muted">
      {t('teeHint', { name: target.displayName })}
    </p>
  );
}
