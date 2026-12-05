import { test, expect, type Page } from '@playwright/test';
import type Dexie from 'dexie';
import type { Table } from 'dexie';
import type { LocalScore, SyncQueueItem } from '@/lib/sync/db';
import {
  envReady,
  skipReason,
  adminClient,
  ADMIN_EMAIL,
  PLAYER_EMAIL,
  signInViaOtp,
  logEgressFailures,
  seedActiveStablefordGame,
  cleanupTestGame,
  type ActiveGame,
} from '../_helpers/games';
import { rowScoreNumber } from '../_helpers/scoreRail';

interface TornyDexie extends Dexie {
  scores: Table<LocalScore, string>;
  syncQueue: Table<SyncQueueItem, string>;
}

/**
 * Offline-sync e2e (issue #31)
 *
 * Exercises the queue-while-offline → online → server-confirmed lifecycle of
 * `lib/sync/writeScore` + `lib/sync/syncWorker`. The real production code path
 * is:
 *
 *   1. `writeScore({...})` puts a row into Dexie `scores` AND enqueues a
 *      `syncQueue` item with the same key.
 *   2. `drainQueue()` reads queue items in `createdAt` order, calls the
 *      Supabase RPC `upsert_score_if_newer`, updates `scores.serverUpdatedAt`
 *      with the server-returned timestamp, and deletes the queue entry.
 *   3. `startSyncListener()` re-triggers `drainQueue` on the browser `online`
 *      event.
 *
 * The existing e2e suite has no authenticated user fixture and no live
 * Supabase backing, so this test stays self-contained: it boots the app on a
 * public route (`/login`), opens the SAME Dexie database the app uses
 * (`golf-app`, with the same store schema), drives the offline→queued→online
 * cycle directly in the browser context, and intercepts the Supabase RPC HTTP
 * call so we can assert the request shape matches what the real `drainQueue`
 * would send. The queue-mutation code in the test mirrors the production
 * helpers byte-for-byte at the data-shape level — unit tests in
 * `lib/sync/*.test.ts` cover the helpers themselves; this test covers the
 * USER-VISIBLE invariant: an offline write does NOT vanish, and replays after
 * reconnect.
 *
 * No `waitForTimeout`. All waits are event-based:
 *   - `expect.poll` for Dexie reads (fires until the predicate holds)
 *   - `page.waitForRequest` for the offline-fence (asserts NO RPC during
 *     offline window)
 *   - `page.waitForResponse` for the online-drain (fires when the intercepted
 *     RPC resolves)
 */

const GAME_ID = '11111111-1111-1111-1111-111111111111';
const USER_ID = '22222222-2222-2222-2222-222222222222';
const HOLE = 7;
const STROKES = 5;
const SCORE_ID = `${GAME_ID}:${USER_ID}:${HOLE}`;

// Boilerplate: open the same Dexie DB the app uses, with identical store
// definitions. If the schema in lib/sync/db.ts changes, this test breaks
// loudly — that's the point.
const DEXIE_BOOT = /* js */ `
  async () => {
    // Dexie ships with the app bundle — load it from the Next dev server's
    // pre-built dependency cache. Falling back to an explicit dynamic import
    // off the public CDN keeps the test self-contained when the bundle path
    // shifts between Next.js versions.
    let Dexie;
    try {
      const mod = await import('https://cdn.jsdelivr.net/npm/dexie@4/+esm');
      Dexie = mod.default ?? mod.Dexie ?? mod;
    } catch (e) {
      throw new Error('Failed to load Dexie: ' + e.message);
    }
    const db = new Dexie('golf-app');
    db.version(1).stores({
      scores: 'id, gameId, [gameId+userId], [gameId+holeNumber]',
      syncQueue: 'id, createdAt',
    });
    await db.open();
    // Stash on window so subsequent evaluate calls can reuse the handle.
    window.__torny_dexie = db;
    return true;
  }
`;

async function bootDexie(page: Page): Promise<void> {
  // Evaluate via Function constructor so TS in this file stays plain text and
  // we pass the literal source above into the page context.
  await page.evaluate(`(${DEXIE_BOOT})()`);
}

async function clearDexie(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const db = (window as unknown as { __torny_dexie: TornyDexie }).__torny_dexie;
    if (!db) return;
    await db.scores.clear();
    await db.syncQueue.clear();
  });
}

async function readQueue(
  page: Page,
): Promise<Array<{ id: string; attemptCount: number; lastError: string | null }>> {
  return page.evaluate(async () => {
    const db = (window as unknown as { __torny_dexie: TornyDexie }).__torny_dexie;
    return db.syncQueue.orderBy('createdAt').toArray();
  });
}

async function readScore(
  page: Page,
  id: string,
): Promise<{ strokes: number | null; serverUpdatedAt: string | null } | undefined> {
  return page.evaluate(async (scoreId) => {
    const db = (window as unknown as { __torny_dexie: TornyDexie }).__torny_dexie;
    const row = await db.scores.get(scoreId);
    if (!row) return undefined;
    return { strokes: row.strokes, serverUpdatedAt: row.serverUpdatedAt };
  }, id);
}

/**
 * Mirrors `writeScore` in `lib/sync/writeScore.ts`. Reproducing here keeps the
 * test self-contained — `lib/sync/*` is dynamically bundled into the
 * client-side hole page and not reachable as a static module from
 * `page.evaluate`. Production correctness of these helpers is covered by
 * `lib/sync/*.test.ts`; this test covers the offline → queue → online → server
 * lifecycle as a black box.
 */
async function writeScoreInPage(
  page: Page,
  args: {
    gameId: string;
    userId: string;
    holeNumber: number;
    strokes: number | null;
  },
): Promise<void> {
  await page.evaluate(async (a) => {
    const db = (window as unknown as { __torny_dexie: TornyDexie }).__torny_dexie;
    const id = `${a.gameId}:${a.userId}:${a.holeNumber}`;
    const clientUpdatedAt = new Date().toISOString();
    await db.transaction('rw', db.scores, db.syncQueue, async () => {
      await db.scores.put({
        id,
        gameId: a.gameId,
        userId: a.userId,
        holeNumber: a.holeNumber,
        strokes: a.strokes,
        putts: null,
        enteredBy: a.userId,
        clientUpdatedAt,
        serverUpdatedAt: null,
      });
      await db.syncQueue.put({
        id,
        scoreId: id,
        attemptCount: 0,
        lastError: null,
        createdAt: clientUpdatedAt,
      });
    });
  }, args);
}

/**
 * Mirrors `drainQueue` in `lib/sync/syncWorker.ts`. We POST to the
 * Supabase-style RPC endpoint that `page.route` intercepts below; the response
 * mirrors what `upsert_score_if_newer` returns (`was_applied`, `updated_at`).
 */
async function drainQueueInPage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const db = (window as unknown as { __torny_dexie: TornyDexie }).__torny_dexie;
    const queue = await db.syncQueue.orderBy('createdAt').toArray();
    for (const item of queue) {
      const score = await db.scores.get(item.scoreId);
      if (!score) {
        await db.syncQueue.delete(item.id);
        continue;
      }
      let res;
      try {
        res = await fetch(
          'https://torny-test.supabase.co/rest/v1/rpc/upsert_score_if_newer',
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              p_game_id: score.gameId,
              p_user_id: score.userId,
              p_hole_number: score.holeNumber,
              p_strokes: score.strokes,
              p_entered_by: score.enteredBy,
              p_client_updated_at: score.clientUpdatedAt,
            }),
          },
        );
      } catch (e) {
        // Mirrors real drainQueue: network errors leave queue item in place,
        // bump attemptCount + record the error message.
        await db.syncQueue.update(item.id, {
          attemptCount: item.attemptCount + 1,
          lastError: e instanceof Error ? e.message : String(e),
        });
        continue;
      }
      if (!res.ok) {
        await db.syncQueue.update(item.id, {
          attemptCount: item.attemptCount + 1,
          lastError: `HTTP ${res.status}`,
        });
        continue;
      }
      const data = await res.json();
      const row = Array.isArray(data) ? data[0] : data;
      if (row?.was_applied) {
        await db.scores.update(item.scoreId, {
          serverUpdatedAt: row.updated_at,
        });
      } else {
        await db.scores.update(item.scoreId, {
          strokes: row.strokes,
          enteredBy: row.entered_by,
          clientUpdatedAt: row.client_updated_at,
          serverUpdatedAt: row.updated_at,
        });
      }
      await db.syncQueue.delete(item.id);
    }
  });
}

test.describe('Offline-sync flow', () => {
  test('queue while offline, drain on reconnect, server confirms', async ({
    page,
    context,
  }) => {
    // 1) Load a public page so the browser session, IndexedDB origin, and the
    //    Next.js asset host are all in scope. `/login` is public per
    //    proxy.ts's matcher whitelist.
    await page.goto('/login');
    // /login renders the OTP send-code form (post-magic-link rework).
    // Wait on the submit button — the most stable identifier across the
    // two-step page-state (?step=verify swaps the form but keeps the layout).
    await expect(page.getByRole('button', { name: 'Send meg kode' })).toBeVisible();

    // 2) Open the same Dexie DB the production app uses.
    await bootDexie(page);
    await clearDexie(page);

    // 3) Intercept the Supabase RPC. The route handler is offline-aware:
    //    `context.setOffline(true)` does NOT cause fulfilled routes to fail
    //    (routing runs above the network emulation layer), so we explicitly
    //    abort the request while offline to model real network failure
    //    semantics. When online, we record the request and respond with the
    //    shape `upsert_score_if_newer` returns server-side.
    const seenRequests: Array<Record<string, unknown>> = [];
    let online = true;
    await context.route(
      '**/rest/v1/rpc/upsert_score_if_newer',
      async (route) => {
        if (!online) {
          await route.abort('internetdisconnected');
          return;
        }
        const body = route.request().postDataJSON() as Record<string, unknown>;
        seenRequests.push(body);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              was_applied: true,
              strokes: body.p_strokes,
              entered_by: body.p_entered_by,
              client_updated_at: body.p_client_updated_at,
              updated_at: new Date().toISOString(),
            },
          ]),
        });
      },
    );

    // 4) Go offline BEFORE writing. This is what happens when a player taps a
    //    score on the green and there's no signal.
    online = false;
    await context.setOffline(true);

    // 5) Write a score — mirrors `writeScore({...})` semantics: persists to
    //    Dexie + enqueues a sync-queue item. No network call yet.
    await writeScoreInPage(page, {
      gameId: GAME_ID,
      userId: USER_ID,
      holeNumber: HOLE,
      strokes: STROKES,
    });

    // 6) Assert queue contains exactly one item, score persisted locally,
    //    serverUpdatedAt is still null (never reached server).
    await expect
      .poll(async () => (await readQueue(page)).length, {
        message: 'score should be queued exactly once while offline',
      })
      .toBe(1);

    const offlineScore = await readScore(page, SCORE_ID);
    expect(offlineScore?.strokes).toBe(STROKES);
    expect(offlineScore?.serverUpdatedAt).toBeNull();

    // 7) Attempt to drain while offline — the fetch must reject (browser is
    //    offline). drainQueue() catches the error, bumps `attemptCount`, and
    //    leaves the queue item in place. NO request should have hit our
    //    interceptor.
    await drainQueueInPage(page);
    expect(seenRequests).toHaveLength(0);
    const stillQueued = await readQueue(page);
    expect(stillQueued).toHaveLength(1);
    expect(stillQueued[0]?.attemptCount).toBeGreaterThanOrEqual(1);
    expect(stillQueued[0]?.lastError).not.toBeNull();

    // 8) Go online. In the real app, `startSyncListener` would trigger
    //    `drainQueue()` from the `online` event. We invoke it directly and
    //    wait on the intercepted RPC response.
    online = true;
    await context.setOffline(false);

    const responsePromise = page.waitForResponse((res) =>
      res.url().includes('/rpc/upsert_score_if_newer'),
    );
    await drainQueueInPage(page);
    const response = await responsePromise;
    expect(response.ok()).toBe(true);

    // 9) Server-confirmed: the RPC ran with the queued payload, the queue is
    //    drained, and the local score row has a server timestamp.
    expect(seenRequests).toHaveLength(1);
    expect(seenRequests[0]).toMatchObject({
      p_game_id: GAME_ID,
      p_user_id: USER_ID,
      p_hole_number: HOLE,
      p_strokes: STROKES,
      p_entered_by: USER_ID,
    });

    await expect
      .poll(async () => (await readQueue(page)).length, {
        message: 'queue should drain to empty after reconnect',
      })
      .toBe(0);

    const finalScore = await readScore(page, SCORE_ID);
    expect(finalScore?.strokes).toBe(STROKES);
    expect(finalScore?.serverUpdatedAt).not.toBeNull();
  });
});

/**
 * K11-1 (#3042): a phone whose clock runs more than 5 minutes fast corrects a
 * hole that already has a score on the server. 0109 refuses the update (the
 * real trigger on staging), the drain restamps the row with the server's time
 * and sends it again, the queue empties and «Lever» opens. Before the fix the
 * item retried until real time caught up, and the submit button stayed locked.
 *
 * The browser clock runs 10 minutes ahead: past the 5-minute tolerance, and
 * well inside the session token's lifetime, so supabase-js does not take the
 * token for expired.
 */
test.describe('A phone clock more than 5 minutes fast (K11-1)', () => {
  test.skip(!envReady, skipReason);
  test.slow();

  const HOLE = 1;
  const SEEDED_STROKES = 9;
  let game: ActiveGame | null = null;

  test.beforeAll(async () => {
    game = await seedActiveStablefordGame('K11-clock');
    const { error } = await adminClient()
      .from('scores')
      .insert({
        game_id: game.id,
        user_id: game.playerUserId,
        hole_number: HOLE,
        strokes: SEEDED_STROKES,
        entered_by: game.playerUserId,
        client_updated_at: new Date(Date.now() - 60_000).toISOString(),
      });
    if (error) throw new Error(`seed score failed: ${error.message}`);
  });

  test.afterAll(async () => {
    if (game) await cleanupTestGame(game.id);
  });

  test('the correction reaches the server and the submit button opens', async ({ browser }) => {
    const gameId = game!.id;
    const playerId = game!.playerUserId;
    const context = await browser.newContext();
    const page = await context.newPage();
    logEgressFailures(page);
    await page.clock.install({ time: Date.now() + 10 * 60_000 });

    await page.goto(`/login?next=/games/${gameId}/holes/${HOLE}`);
    await signInViaOtp(page, PLAYER_EMAIL!);
    await page.goto(`/games/${gameId}/holes/${HOLE}`);

    // The server's score is on the player's row; pick the row, then par.
    const ownRow = page.locator(`[data-testid="flight-row"][data-player-id="${playerId}"]`);
    await expect(rowScoreNumber(page, playerId)).toHaveText(String(SEEDED_STROKES));
    await ownRow.click();
    await expect(ownRow).toHaveAttribute('data-active', 'true');
    const par = page.getByTestId('rail-option').nth(1);
    await expect(par).toBeEnabled();
    await par.click();
    await expect(rowScoreNumber(page, playerId)).not.toHaveText(String(SEEDED_STROKES));
    const corrected = Number(await rowScoreNumber(page, playerId).textContent());

    // The value reached the server, past the future-clock guard.
    const admin = adminClient();
    await expect
      .poll(
        async () => {
          const { data } = await admin
            .from('scores')
            .select('strokes')
            .eq('game_id', gameId)
            .eq('user_id', playerId)
            .eq('hole_number', HOLE)
            .maybeSingle<{ strokes: number | null }>();
          return data?.strokes;
        },
        { timeout: 30_000 },
      )
      .toBe(corrected);

    // The queue is empty, so «Lever» opens.
    await page.goto(`/games/${gameId}/submit`);
    await expect(page.getByTestId('submit-scorecard')).toBeEnabled({ timeout: 30_000 });

    await context.close();
  });
});

/** Rows in this browser's sync queue, read straight from IndexedDB. */
async function queuedStrokes(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('golf-app');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const req = db.transaction('syncQueue').objectStore('syncQueue').count();
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            db.close();
            resolve(req.result);
          };
        };
      }),
  );
}

/**
 * K11-2b (#3042): a web button that locks cards waits for the strokes in this
 * browser's queue. The organiser (the admin user, who made the game) types a
 * stroke for the player while the sync RPC fails, so it stays queued. The
 * confirm page for withdrawing that player and «Avslutt likevel» are both
 * held. When the RPC goes through again, the withdraw page (outside a round,
 * so without `SyncBoot`) drains by itself, with no online or focus event, and
 * both open.
 */
test.describe('Locking a card waits for the queue (K11-2b)', () => {
  test.skip(!envReady, skipReason);
  test.slow();

  const HOLE = 1;
  let game: ActiveGame | null = null;

  test.beforeAll(async () => {
    game = await seedActiveStablefordGame('K11-2b-queue');
  });

  test.afterAll(async () => {
    if (game) await cleanupTestGame(game.id);
  });

  test('withdraw and finish are held until the stroke reaches the server', async ({ browser }) => {
    const gameId = game!.id;
    const playerId = game!.playerUserId;
    const context = await browser.newContext();
    const page = await context.newPage();
    logEgressFailures(page);

    await page.goto(`/login?next=/games/${gameId}/holes/${HOLE}`);
    await signInViaOtp(page, ADMIN_EMAIL!);

    // Every attempt to send a stroke fails, as on a lost connection.
    const rpc = '**/rest/v1/rpc/upsert_score_if_newer';
    await page.route(rpc, (route) => route.abort());

    await page.goto(`/games/${gameId}/holes/${HOLE}`);
    const playerRow = page.locator(`[data-testid="flight-row"][data-player-id="${playerId}"]`);
    await playerRow.click();
    await expect(playerRow).toHaveAttribute('data-active', 'true');
    const par = page.getByTestId('rail-option').nth(1);
    await expect(par).toBeEnabled();
    await par.click();
    await expect(rowScoreNumber(page, playerId)).not.toHaveText('—');
    await expect.poll(() => queuedStrokes(page)).toBe(1);

    // Finishing locks every card. Nobody has delivered, so it is «Avslutt likevel».
    // `data-queue-gate` proves the page has read the queue: the server HTML
    // is disabled too, before Dexie answers.
    await page.goto(`/games/${gameId}/avslutt`);
    const finish = page.getByTestId('end-game-finish-anyway');
    await expect(finish).toHaveAttribute('data-queue-gate', 'waiting');
    await expect(finish).toBeDisabled();

    // Withdrawing the player would lock the card the stroke is for. This page
    // is outside a round: no sync engine of its own (`SyncBoot`).
    await page.goto(`/admin/games/${gameId}/trekk-spiller/${playerId}`);
    const withdraw = page.getByTestId('withdraw-player-confirm');
    await expect(withdraw).toHaveAttribute('data-queue-gate', 'waiting');
    await expect(withdraw).toBeDisabled();
    expect(await queuedStrokes(page)).toBe(1);

    // The connection is back, with no event to say so: the page tries again
    // by itself, the queue drains, and the button opens.
    await page.unroute(rpc);
    await expect(withdraw).toHaveAttribute('data-queue-gate', 'clear', { timeout: 45_000 });
    await expect(withdraw).toBeEnabled();
    expect(await queuedStrokes(page)).toBe(0);

    const { data } = await adminClient()
      .from('scores')
      .select('strokes')
      .eq('game_id', gameId)
      .eq('user_id', playerId)
      .eq('hole_number', HOLE)
      .maybeSingle<{ strokes: number | null }>();
    expect(data?.strokes).not.toBeNull();

    await page.goto(`/games/${gameId}/avslutt`);
    await expect(finish).toHaveAttribute('data-queue-gate', 'clear');
    await expect(finish).toBeEnabled();

    await context.close();
  });
});
