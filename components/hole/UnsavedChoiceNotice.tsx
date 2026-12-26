'use client';

// A choice on a hole that was not saved after the player went on: «Hull 7:
// Bingo til Nina ble ikke lagret.» One notice per hole, right under
// `SyncBanner` on every page of the round. The hole on the screen has none:
// there the card shows the error itself.
//
// The notice goes away when the choice is saved or the player closes it. It
// sends nothing again: the player goes to the hole and chooses once more. The
// app has the same one in `native/app/src/components/UnsavedChoiceNotice.tsx`.
import { useTranslations } from 'next-intl';
import { useUnsavedChoices } from '@/hooks/useUnsavedChoices';
import { Link, usePathname } from '@/i18n/navigation';
import { dismissUnsavedChoices, unsavedHoles } from '@/lib/choices/unsavedChoices';

export function UnsavedChoiceNotice({ gameId }: { gameId: string }) {
  const t = useTranslations('holes.unsavedChoice');
  const onScreen = usePathname().match(/\/holes\/(\d+)$/);
  const holes = unsavedHoles(
    useUnsavedChoices(),
    [gameId],
    onScreen ? { gameId, holeNumber: Number(onScreen[1]) } : null,
  );
  if (holes.length === 0) return null;

  return (
    <div className="flex flex-col gap-1 px-3 pt-2">
      {holes.map(({ holeNumber, whats }) => (
        <div
          key={holeNumber}
          role="alert"
          data-testid={`unsaved-hole-${holeNumber}`}
          className="flex items-start justify-between gap-2 rounded-xl border border-danger/30 bg-danger/[0.08] px-3 py-2 text-danger"
        >
          <div className="min-w-0 text-sm font-medium leading-tight">
            {whats.map((what) => (
              <p key={what} className="mt-1 break-words">
                {t('notSaved', { hole: holeNumber, what })}
              </p>
            ))}
            <Link
              href={`/games/${gameId}/holes/${holeNumber}`}
              className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-2"
            >
              {t('goToHole', { hole: holeNumber })}
            </Link>
          </div>
          <button
            type="button"
            aria-label={t('closeLabel', { hole: holeNumber })}
            onClick={() => dismissUnsavedChoices(gameId, holeNumber)}
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-current px-2.5 text-sm font-medium"
          >
            {t('close')}
          </button>
        </div>
      ))}
    </div>
  );
}
