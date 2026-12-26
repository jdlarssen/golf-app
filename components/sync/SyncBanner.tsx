'use client';

import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import {
  localDb,
  type ConflictRecord,
  type SyncQueueItem,
  type TeeShotQueueItem,
} from '@/lib/sync/db';
import { currentDeviceUserId } from '@/lib/sync/currentUser';
import { drainQueue } from '@/lib/sync/syncWorker';
import {
  summarizeQuarantine,
  formatHoleList,
  parseRowKey,
} from '@/lib/sync/quarantineSummary';
import { isActiveForGame } from '@/lib/sync/queueScope';
import { isLockedCardError } from '@/lib/sync/classifyError';
import {
  refusedItems,
  refusedPlayers,
  type RefusedStroke,
  type SyncPerson,
} from '@/lib/sync/refusedStrokes';
import { groupConflicts, type ConflictReason } from '@/lib/sync/conflictGroups';
import { Disclosure } from '@/components/ui/Disclosure';

/**
 * #2580: an item from either queue — strokes (`syncQueue`) or tee shots
 * (`teeShotQueue`, the ones with `teeShotId`). Counting, scoping and the
 * quarantine summary read both alike; «fjern» deletes each from its own table.
 */
type BannerQueueItem = SyncQueueItem | TeeShotQueueItem;

function isTeeShotItem(item: BannerQueueItem): item is TeeShotQueueItem {
  return 'teeShotId' in item;
}

const CONFLICT_KEYS = {
  'team-delivered': 'conflictNoticeTeamDelivered',
  marker: 'conflictNoticeMarker',
  own: 'conflictNotice',
} as const satisfies Record<ConflictReason, string>;

const STUCK_THRESHOLD_MS = 30_000;
const RETRY_MIN_FEEDBACK_MS = 500;

/**
 * Map raw Supabase / fetch error strings to a `SyncBanner` message key naming a
 * short explanation a player can act on. The caller runs the key through
 * `t()`, so the copy follows the active locale. The raw error is still kept in
 * Dexie's queue.lastError for diagnostics — only the banner copy is friendlied
 * up.
 *
 * The return type is the literal key union rather than `string` because
 * next-intl type-checks `t()` arguments against the no.json catalog
 * (see `i18n/types.d.ts`).
 *
 * Common cases observed during pilot testing:
 *   - Safari offline: "TypeError: Load failed"
 *   - Chrome offline: "TypeError: Failed to fetch"
 *   - Firefox offline: "NetworkError when attempting to fetch resource."
 *   - Supabase session expired: includes "JWT" / "expired" / "401"
 *   - RLS denied: includes "permission" / "forbidden" / "row-level"
 */
function friendlySyncError(
  rawError: string | null,
):
  | 'errorNetwork'
  | 'errorAuth'
  | 'errorPermission'
  | 'errorRateLimit'
  | 'errorGeneric' {
  if (!rawError) return 'errorGeneric';
  const lower = rawError.toLowerCase();
  if (
    lower.includes('load failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed')
  ) {
    return 'errorNetwork';
  }
  if (
    lower.includes('jwt') ||
    lower.includes('expired') ||
    lower.includes('session') ||
    lower.includes('401') ||
    lower.includes('unauthorized')
  ) {
    return 'errorAuth';
  }
  if (
    lower.includes('permission') ||
    lower.includes('forbidden') ||
    lower.includes('row-level') ||
    lower.includes('403')
  ) {
    return 'errorPermission';
  }
  if (
    lower.includes('rate limit') ||
    lower.includes('429') ||
    lower.includes('too many')
  ) {
    return 'errorRateLimit';
  }
  return 'errorGeneric';
}

/**
 * The quarantine's «what now?» line. A locked-card refusal (#2211) can never
 * be sent, so re-entering the stroke would only be refused again — say why
 * instead, and point to reopening the card.
 */
function QuarantineHint({ lockedOnly }: { lockedOnly: boolean }) {
  const t = useTranslations('SyncBanner');
  return lockedOnly ? (
    <p
      data-testid="quarantine-locked-hint"
      className="mt-1 text-xs font-normal opacity-80"
    >
      {t('quarantineLockedHint')}
    </p>
  ) : (
    <p className="mt-1 text-xs font-normal opacity-80">
      {t('quarantineRecoveryHint')}
    </p>
  );
}

/** «… fra en annen runde» needs a round to be "other" than, so the global banner says it plainly (#1391). */
function OtherGameLine({ gameId, count, scoped }: { gameId: string; count: number; scoped: boolean }) {
  const t = useTranslations('SyncBanner');
  return (
    <p className="break-words">
      {t(scoped ? 'quarantineOtherGame' : 'quarantineGlobalGame', { count })}{' '}
      <Link
        data-testid="quarantine-open-game"
        href={`/games/${gameId}`}
        className="underline underline-offset-2"
      >
        {t('quarantineOpenGame')}
      </Link>
    </p>
  );
}

const actionButtonClasses =
  'inline-flex min-h-[44px] items-center rounded-full border border-current px-3 text-sm font-medium transition-opacity disabled:opacity-50';

/**
 * Strokes the server refuses for another player (`lib/sync/refusedStrokes.ts`).
 * In the round: who, which holes and which numbers. Elsewhere: how many, with a
 * link to the round, where the numbers are. Nothing to dismiss: the strokes are
 * not sent, and this phone has the only copy.
 */
function RefusedStrokes({
  items,
  people,
  scoped,
  retrying,
  onRetry,
}: {
  items: readonly SyncQueueItem[];
  people: readonly SyncPerson[];
  scoped: boolean;
  retrying: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations('SyncBanner');
  const locale = useLocale();
  const ids = items.map((i) => i.scoreId);
  const scores = useLiveQuery(
    async () => (await localDb.scores.bulkGet(ids)).filter((s) => s !== undefined),
    [ids.join()],
  );
  const players = refusedPlayers(items, scores ?? []);
  if (scoped && players.length === 0) return null;

  const strokeText = ({ holeNumber: hole, strokes, putts }: RefusedStroke) =>
    strokes != null
      ? t('refusedStrokes', { strokes, hole })
      : putts != null
        ? t('refusedPutts', { putts, hole })
        : t('refusedCleared', { hole });
  const byGame = new Map<string, number>();
  for (const id of ids) {
    const from = parseRowKey(id)?.gameId ?? '';
    byGame.set(from, (byGame.get(from) ?? 0) + 1);
  }

  return (
    <div
      data-testid="refused-strokes"
      className="pointer-events-auto space-y-2 rounded-xl border px-3 py-2 shadow-sm bg-danger/[0.08] border-danger/30 text-danger"
    >
      {scoped
        ? players.map(({ userId, strokes }) => {
            const name = people.find((p) => p.userId === userId)?.name;
            const list = new Intl.ListFormat(locale, { type: 'conjunction' }).format(strokes.map(strokeText));
            return (
              <div key={userId} className="text-sm font-medium leading-tight">
                <p className="break-words">{t('refusedPlayer', { name: name || t('refusedUnknownPlayer'), list })}</p>
                <p className="mt-1 font-normal">{name ? t('refusedPlayerHint', { name }) : t('refusedUnknownHint')}</p>
              </div>
            );
          })
        : [...byGame].map(([gameId, count]) => (
            <p key={gameId} className="break-words text-sm font-medium leading-tight">
              {t('refusedGlobal', { count })}{' '}
              <Link href={`/games/${gameId}`} className="underline underline-offset-2">
                {t('quarantineOpenGame')}
              </Link>
            </p>
          ))}
      <button type="button" onClick={onRetry} disabled={retrying} className={actionButtonClasses}>
        {retrying ? t('retrying') : t('retry')}
      </button>
    </div>
  );
}

const NOBODY: readonly SyncPerson[] = [];

/**
 * Sync status for the player. Mounted twice with different jobs:
 *
 *  - **Scoped** (`gameId` given) from the round layout — speaks for the round
 *    on screen, conflict notices included.
 *  - **Global** (no `gameId`) from the root layout via `GlobalSyncBannerGate`
 *    (#1391) — counts every still-retrying and quarantined stroke so stranded
 *    strokes are visible on Hjem, Innboks, Klubbhuset and Profil too. Conflict
 *    notices stay out of this mode (#1370): their copy («Hull 7 ble endret …»)
 *    names no round. The exception is a stroke that came after the team
 *    delivered, which gets the quarantine's line with a link to its round.
 */
export function SyncBanner({
  gameId,
  people = NOBODY,
}: {
  gameId?: string;
  /** The round's players, for the notice about strokes the server refuses. */
  people?: readonly SyncPerson[];
}) {
  const t = useTranslations('SyncBanner');
  const locale = useLocale();
  const pathname = usePathname();
  const queue = useLiveQuery<BannerQueueItem[] | undefined>(async () => {
    const [strokes, teeShots] = await Promise.all([
      localDb.syncQueue.toArray(),
      localDb.teeShotQueue.toArray(),
    ]);
    return [...strokes, ...teeShots];
  }, []);
  // Conflicts (#688 Part 2): records written by syncWorker when server silently
  // overwrites a score the current user had entered. One notice per reason, and
  // its OK removes the whole group. `groupConflicts` picks the ones this instance shows.
  const conflicts = useLiveQuery<ConflictRecord[] | undefined>(() => localDb.conflicts.toArray(), []);
  const conflictGroups = groupConflicts(conflicts ?? [], gameId ?? null);
  // Tick `now` once per second so the "is older than 30s" check re-evaluates
  // without depending on Dexie writes (queue can sit unchanged for minutes).
  const [now, setNow] = useState(() => Date.now());
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Who is signed in on this phone: a refusal on their own card is another matter.
  // Asked again when the queue moves: a session lost since gets the same refusal.
  const [viewerId, setViewerId] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    void currentDeviceUserId().then((id) => {
      if (!gone) setViewerId(id);
    });
    return () => {
      gone = true;
    };
  }, [queue]);

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    await Promise.all([
      drainQueue(),
      new Promise((r) => setTimeout(r, RETRY_MIN_FEEDBACK_MS)),
    ]);
    setRetrying(false);
  };

  // Strokes the server refuses for another player have a notice of their own,
  // beside whatever the rest of the queue has to say.
  const strokeItems = (queue ?? []).filter((i): i is SyncQueueItem => !isTeeShotItem(i));
  const refused = (gameId != null
    ? [gameId]
    : [...new Set(strokeItems.map((i) => parseRowKey(i.scoreId)?.gameId ?? ''))]
  ).flatMap((id) => refusedItems(strokeItems, { gameId: id, viewerId, people }));

  const handleDismissConflicts = async (conflictIds: string[]) => {
    await localDb.conflicts.bulkDelete(conflictIds);
  };

  // Render the queue-related banner.
  const queueBanner = (() => {
    if (!queue || queue.length === 0) return null;

    // Quarantined items (#668): drainQueue gave up after a permanently-failing
    // sync. They never retry, so they're surfaced separately from the still-
    // retrying "active" items — a lost stroke must never be silent. Kept
    // UNFILTERED across games on purpose: the quarantine branch below names
    // stranded strokes from other rounds too (#1369).
    //
    // A dismissed item (p18) no longer shows here; it stays in the queue so
    // the hole keeps saying «not saved».
    const shown = queue.filter((i) => i.dismissedAt == null);
    const abandoned = shown.filter((i) => i.abandonedAt != null);
    // Active items are scoped to the round on screen (#1370). "N strokes
    // waiting", the error copy and «Prøv igjen» describe THIS round — a stroke
    // still retrying for another round is that round's business, and drainQueue
    // keeps pushing it regardless of which banner is mounted.
    const refusedIds = new Set(refused.map((i) => i.id));
    const active = queue.filter(
      (i) =>
        (isTeeShotItem(i) || !refusedIds.has(i.id)) &&
        (gameId != null ? isActiveForGame(i, gameId) : i.abandonedAt == null),
    );

    const oldestCreatedAt = active.reduce((acc, i) => {
      const t = new Date(i.createdAt).getTime();
      return t < acc ? t : acc;
    }, Number.POSITIVE_INFINITY);
    const oldestAgeMs = now - oldestCreatedAt;
    const hasErrors = active.some(
      (i) => i.attemptCount > 0 || i.lastError != null,
    );
    const isStuck = active.length > 0 && oldestAgeMs > STUCK_THRESHOLD_MS;

    if (abandoned.length === 0 && !hasErrors && !isStuck) return null;

    // Retry only does something for active items; quarantined items are skipped
    // by drainQueue, so hide the button when there's nothing left to retry.
    const showRetry = active.length > 0;

    // Quarantine variant (#1369): name the affected holes, link to them, show
    // the raw error without hover, and offer a confirmed cleanup path.
    if (abandoned.length > 0) {
      const summary = summarizeQuarantine(shown, gameId ?? null);
      const { currentGame, otherGames } = summary;

      // Deleting only the ids that were quarantined at render time guarantees
      // active (still-retrying) items are never swept up. The confirm guards
      // strokes that could still be sent; a locked-card refusal (#2211) never
      // can, and the phone already shows the server's number, so it is skipped.
      const handleDismissQuarantine = async () => {
        if (
          !summary.lockedOnly &&
          !window.confirm(t('quarantineDismissConfirm'))
        ) {
          return;
        }
        // A locked refusal is settled: the phone shows the server's number,
        // so the item goes. Anything else never reached the server (p18): it
        // is only marked dismissed, so the hole keeps saying «not saved».
        const locked = abandoned.filter((i) => isLockedCardError(i.lastError));
        const unsent = abandoned.filter((i) => !isLockedCardError(i.lastError));
        const teeShotIds = locked.filter(isTeeShotItem).map((i) => i.id);
        const strokeIds = locked.filter((i) => !isTeeShotItem(i)).map((i) => i.id);
        const dismissedAt = new Date().toISOString();
        await Promise.all([
          strokeIds.length > 0 ? localDb.syncQueue.bulkDelete(strokeIds) : null,
          teeShotIds.length > 0 ? localDb.teeShotQueue.bulkDelete(teeShotIds) : null,
        ]);
        // Stamp only an item that is STILL quarantined: a hole re-entered
        // since the render is an active item again, and a stamp on it would
        // hide its next quarantine.
        if (unsent.length > 0) {
          await localDb.transaction('rw', localDb.syncQueue, localDb.teeShotQueue, async () => {
            for (const i of unsent) {
              const table = isTeeShotItem(i) ? localDb.teeShotQueue : localDb.syncQueue;
              const current = await table.get(i.id);
              if (current?.abandonedAt != null) await table.update(i.id, { dismissedAt });
            }
          });
        }
      };

      return (
        <div
          data-testid="quarantine-banner"
          className="pointer-events-auto rounded-xl border px-3 py-2 shadow-sm bg-danger/[0.08] border-danger/30 text-danger"
        >
          <div className="space-y-1 text-sm font-medium leading-tight">
            {currentGame && (
              <p className="break-words">
                {t('quarantineHoles', {
                  count: currentGame.holes.length,
                  holes: formatHoleList(currentGame.holes, locale),
                })}
              </p>
            )}
            {otherGames.map((game) => (
              <OtherGameLine key={game.gameId} gameId={game.gameId} count={game.count} scoped={gameId != null} />
            ))}
            {!currentGame && otherGames.length === 0 && (
              // Every scoreId failed to parse (never expected) — degrade to the
              // pre-#1369 generic message rather than an empty banner.
              <p className="break-words">
                {t('abandonedMessage', { count: summary.totalCount })}
              </p>
            )}
          </div>
          <QuarantineHint lockedOnly={summary.lockedOnly} />
          {currentGame && (
            <div className="mt-1 flex flex-wrap gap-x-3">
              {currentGame.holes.map((hole) => (
                <Link
                  key={hole}
                  data-testid="quarantine-open-hole"
                  href={`/games/${currentGame.gameId}/holes/${hole}`}
                  className="inline-flex min-h-[44px] items-center text-sm font-semibold underline underline-offset-2"
                >
                  {t('quarantineOpenHole', { holeNumber: hole })}
                </Link>
              ))}
            </div>
          )}
          {summary.errors.length > 0 && (
            <Disclosure
              id="quarantine-details"
              title={t('quarantineDetailsTitle')}
              className="mt-2"
            >
              <ul className="space-y-1 text-xs text-muted">
                {summary.errors.map((error) => (
                  <li key={error} className="break-words">
                    {error}
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="quarantine-dismiss"
              onClick={() => void handleDismissQuarantine()}
              className={actionButtonClasses}
            >
              {t('quarantineDismiss')}
            </button>
            {showRetry && (
              <button
                type="button"
                onClick={handleRetry}
                disabled={retrying}
                className={actionButtonClasses}
              >
                {retrying ? t('retrying') : t('retry')}
              </button>
            )}
          </div>
        </div>
      );
    }

    // Active-only variant: still-retrying items (transient errors / stuck
    // queue). Compact one-row banner, unchanged behavior from before #1369.
    const rawError = active.find((i) => i.lastError)?.lastError ?? null;
    const errorKey = friendlySyncError(rawError);
    const message = hasErrors
      ? t('errorWithQueue', {
          error: t(errorKey),
          count: active.length,
        })
      : t('queueWaiting', { count: active.length });

    // #1371: an expired session tells the player to log in again but offered
    // no way there — retry just re-runs the same failing sync. The next-param
    // must carry the locale prefix itself (login's redirect consumes it raw,
    // same contract as proxy.ts' login redirect).
    const showLogin = hasErrors && errorKey === 'errorAuth';
    const loginNext =
      locale === routing.defaultLocale ? pathname : `/${locale}${pathname}`;

    const toneClasses = hasErrors
      ? 'bg-danger/[0.08] border-danger/30 text-danger'
      : 'bg-warning/[0.10] border-warning/40 text-warning-text';

    return (
      <div
        className={`pointer-events-auto flex items-center justify-between gap-2 rounded-xl border px-3 py-2 shadow-sm ${toneClasses}`}
      >
        <div className="min-w-0 text-sm font-medium leading-tight">
          <div className="break-words">{message}</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {showLogin && (
            <Link
              href={`/login?next=${encodeURIComponent(loginNext)}`}
              className="inline-flex min-h-[44px] items-center rounded-full border border-current px-2.5 text-sm font-medium"
            >
              {t('loginAction')}
            </Link>
          )}
          {showRetry && (
            <button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              className="inline-flex min-h-[44px] items-center rounded-full border border-current px-2.5 text-sm font-medium transition-opacity disabled:opacity-50"
            >
              {retrying ? t('retrying') : t('retry')}
            </button>
          )}
        </div>
      </div>
    );
  })();

  if (!queueBanner && refused.length === 0 && conflictGroups.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-0 z-40 px-3 pt-2 pointer-events-none flex flex-col gap-1"
      style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top, 0px))' }}
    >
      {refused.length > 0 && (
        <RefusedStrokes
          items={refused}
          people={people}
          scoped={gameId != null}
          retrying={retrying}
          onRetry={() => void handleRetry()}
        />
      )}
      {queueBanner}
      {conflictGroups.map(({ gameId: from, reason, holes, ids }) => (
        <div
          key={`${from}:${reason}`}
          data-testid="conflict-notice"
          data-conflict-variant={reason}
          className="pointer-events-auto flex items-center justify-between gap-2 rounded-xl border px-3 py-2 shadow-sm bg-warning/[0.10] border-warning/40 text-warning-text"
        >
          <div className="min-w-0 text-sm font-medium leading-tight">
            {from === gameId ? (
              <div className="break-words">
                {t(CONFLICT_KEYS[reason], { count: holes.length, holes: formatHoleList(holes, locale) })}
              </div>
            ) : (
              <>
                <OtherGameLine gameId={from} count={ids.length} scoped={gameId != null} />
                <p className="mt-1 text-xs font-normal opacity-80">{t('conflictTeamDeliveredHint')}</p>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleDismissConflicts(ids)}
            className="tap-extend shrink-0 rounded-full border border-current px-2.5 py-1 text-sm font-medium [--tap-extend:-10px_0]"
          >
            {t('conflictDismiss')}
          </button>
        </div>
      ))}
    </div>
  );
}
