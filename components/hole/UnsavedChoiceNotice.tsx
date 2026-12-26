'use client';

// A choice on a hole that was not saved after the player went on: «Hull 7:
// Bingo til Nina ble ikke lagret.» One notice per hole, right under
// `SyncBanner` on every page of the round. The hole on the screen has none:
// there the card shows the error itself.
//
// The notice goes away when the choice is saved or the player closes it. It
// sends nothing again: the player goes to the hole and chooses once more.
//
// It shows every round on the list, not only the one on the page: a split cup
// day is two games, and hole 9 can fail after the player is on hole 10. The
// list lives in this tab's memory only, so it holds what was just played. The
// app's notice (`native/app/src/components/UnsavedChoiceNotice.tsx`) knows the
// other half of the day and shows only the round and that half.
import { useTranslations } from 'next-intl';
import { useUnsavedChoices } from '@/hooks/useUnsavedChoices';
import { Link, usePathname } from '@/i18n/navigation';
import { dismissUnsavedChoices, unsavedHoles } from '@/lib/choices/unsavedChoices';

export function UnsavedChoiceNotice({ gameId }: { gameId: string }) {
  const t = useTranslations('holes.unsavedChoice');
  const onScreen = usePathname().match(/\/holes\/(\d+)$/);
  const unsaved = useUnsavedChoices();
  const holes = unsavedHoles(
    unsaved,
    unsaved.map((choice) => choice.gameId),
    onScreen ? { gameId, holeNumber: Number(onScreen[1]) } : null,
  );
  if (holes.length === 0) return null;

  return (
    <div className="flex flex-col gap-1 px-3 pt-2">
      {holes.map(({ gameId: holeGameId, holeNumber, whats }) => (
        <div
          key={`${holeGameId}-${holeNumber}`}
          role="alert"
          data-testid={`unsaved-hole-${holeNumber}`}
          className="rounded-xl border border-danger/30 bg-danger/[0.08] px-3 py-2 text-sm font-medium leading-tight text-danger"
        >
          {whats.map((what) => (
            <p key={what} className="mt-1 break-words">
              {t('notSaved', { hole: holeNumber, what })}
            </p>
          ))}
          <div className="flex items-center justify-between gap-2">
            <Link
              href={`/games/${holeGameId}/holes/${holeNumber}`}
              className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-2"
            >
              {t('goToHole', { hole: holeNumber })}
            </Link>
            <button
              type="button"
              aria-label={t('closeLabel', { hole: holeNumber })}
              onClick={() => dismissUnsavedChoices(holeGameId, holeNumber)}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-current px-2.5"
            >
              {t('close')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
