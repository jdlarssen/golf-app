import { numbersOn } from './cardProgress';
import {
  cardOf,
  readStoredLink,
  takeOverFromOldLinks,
  withAnswer,
  withLink,
  withStroke,
  withoutNotice,
  withWaitingFrom,
  writeStoredLink,
  type StoredLink,
} from './storedLink';
import {
  MAX_STROKES_PER_CALL,
  type DeliverAnswer,
  type LinkState,
  type SaveStrokesAnswer,
  type StrokeEntry,
} from './types';

/**
 * The scoring link's page without the page (#3174): keeps the card and the
 * waiting strokes on the phone, and talks to `/api/foring`. A stroke is on the
 * phone before anything is sent, so a tap never waits for the network, and a
 * stroke leaves the phone only when the server has answered for it.
 */

export type LinkSnapshot = {
  /** Null until the first answer, when the phone has nothing from before. */
  stored: StoredLink | null;
  /** Whether the last call reached the server. `unknown` before the first. */
  contact: 'unknown' | 'ok' | 'lost';
  /**
   * Whether strokes can be entered now. True without network too, once the
   * round should have started: the server decides when it gets them.
   */
  open: boolean;
  /** The phone refused to keep the strokes: they are gone if the page is closed. */
  onlyInMemory: boolean;
};

/** `refused`: the numbers changed after they were shown, so nothing was delivered. The next tap delivers. */
export type DeliverOutcome = 'delivered' | 'refused' | 'failed';

export type LinkClient = {
  getSnapshot(): LinkSnapshot;
  subscribe(listener: () => void): () => void;
  /** Starts talking to the server; the returned function stops it. */
  start(): () => void;
  enter(playerId: string, hole: number, strokes: number): void;
  showHole(hole: number): void;
  closeNotice(notice: 'refused' | 'replaced'): void;
  sync(): Promise<void>;
  deliver(playerIds: string[]): Promise<DeliverOutcome>;
};

export const SYNC_INTERVAL_MS = 20_000;
/** Lets a run of taps on the same number go as one stroke. */
const SEND_DELAY_MS = 700;
const CALL_TIMEOUT_MS = 15_000;

export function createLinkClient(key: string): LinkClient {
  const listeners = new Set<() => void>();
  // The copy in memory carries the page when the phone refuses localStorage.
  let stored = load();
  // True when the phone refused the last write: what it has is then older.
  let onlyInMemory = false;
  // The stamp of the newest stroke the server has answered for, per player and
  // hole. An older copy on the phone may still list it as waiting.
  const answered = new Map<string, number>();
  let contact: LinkSnapshot['contact'] = 'unknown';
  let snapshot = makeSnapshot();
  let running: Promise<void> | null = null;
  let again = false;
  let sendTimer: ReturnType<typeof setTimeout> | undefined;

  function load(): StoredLink | null {
    try {
      return readStoredLink(window.localStorage, key);
    } catch {
      return null;
    }
  }

  function makeSnapshot(): LinkSnapshot {
    return { stored, contact, open: isOpen(), onlyInMemory };
  }

  function isOpen(): boolean {
    const link = stored?.link;
    if (link?.state === 'active') return true;
    if (link?.state !== 'not_started' || contact !== 'lost') return false;
    return link.card.teeOffAt !== null && Date.parse(link.card.teeOffAt) <= Date.now();
  }

  function publish() {
    snapshot = makeSnapshot();
    listeners.forEach((listener) => listener());
  }

  /** False when the phone did not keep it. */
  function save(next: StoredLink): boolean {
    stored = next;
    try {
      writeStoredLink(window.localStorage, key, next);
      onlyInMemory = false;
    } catch {
      // Full or refused: the strokes stay in memory and are sent from there.
      onlyInMemory = true;
    }
    return !onlyInMemory;
  }

  const slot = (entry: StrokeEntry) => `${entry.playerId}:${entry.hole}`;
  const isAnswered = (entry: StrokeEntry) =>
    Date.parse(entry.at) <= (answered.get(slot(entry)) ?? -Infinity);

  /**
   * Another tab on the same link may have written since. When this one could
   * not write, both copies can hold strokes the other lacks.
   */
  function current(): StoredLink | null {
    const onPhone = load();
    if (!onlyInMemory || !stored) return onPhone ?? stored;
    return withWaitingFrom(
      stored,
      (onPhone?.waiting ?? []).filter((entry) => !isAnswered(entry)),
    );
  }

  function takeLink(link: LinkState) {
    const next = withLink(current(), link);
    save(next);
    try {
      stored = takeOverFromOldLinks(window.localStorage, key, next, save, isAnswered);
    } catch {
      // Without localStorage there is no old entry to take over.
    }
  }

  /**
   * One call, with its answer read to the end. The time limit covers the body
   * too: a network that dies halfway would otherwise hold the queue for good.
   */
  async function call(path: string, body?: unknown): Promise<{ status: number; ok: boolean; answer: () => unknown }> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), CALL_TIMEOUT_MS);
    try {
      const response = await fetch(`/api/foring${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          authorization: `Bearer ${key}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
        signal: abort.signal,
      });
      const text = await response.text();
      return { status: response.status, ok: response.ok, answer: () => JSON.parse(text) as unknown };
    } finally {
      clearTimeout(timer);
    }
  }

  /** One round trip. True when there is more to do at once. */
  async function step(): Promise<boolean> {
    stored = current();
    const waiting = stored?.waiting.slice(0, MAX_STROKES_PER_CALL) ?? [];
    const sending = waiting.length > 0 && stored?.link.state === 'active';
    const response = sending ? await call('/slag', { strokes: waiting }) : await call('');

    // Strokes can be entered while the answer is on its way. From here to the
    // save nothing waits, so the card read by `current()` is the newest.
    if (response.status === 404) {
      const body = response.answer() as LinkState;
      if (body.state !== 'link_off') throw new Error('404');
      takeLink(body);
      return false;
    }
    if (!response.ok) throw new Error(String(response.status));

    if (!sending) {
      takeLink(response.answer() as LinkState);
      // The round is open and strokes wait: send them now.
      return stored?.link.state === 'active' && stored.waiting.length > 0;
    }
    const before = current();
    if (!before) return false;
    const next = withAnswer(before, waiting, response.answer() as SaveStrokesAnswer);
    waiting
      .filter((sent) => !next.waiting.some((left) => slot(left) === slot(sent) && left.at === sent.at))
      .forEach((sent) => answered.set(slot(sent), Date.parse(sent.at)));
    save(next);
    return (
      next.link.state === 'active' &&
      next.waiting.length > 0 &&
      next.waiting.length < before.waiting.length
    );
  }

  async function run() {
    try {
      do {
        again = false;
        while (await step()) publish();
        // Shown before the next round: a notice must be seen before it can be closed.
        publish();
      } while (again);
      contact = 'ok';
    } catch {
      // No network, a slow answer, too many calls or a server error: the
      // strokes stay on the phone, and the next round tries again.
      contact = 'lost';
    }
    publish();
  }

  function sync(): Promise<void> {
    clearTimeout(sendTimer);
    if (running) {
      again = true;
      return running;
    }
    running = run().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      const onVisibility = () => {
        // Also on the way out: a phone in the pocket may not run the timer.
        void sync();
      };
      const onOnline = () => void sync();
      const onStorage = () => {
        stored = current();
        publish();
      };
      const timer = setInterval(() => {
        if (document.visibilityState === 'visible') void sync();
      }, SYNC_INTERVAL_MS);
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('online', onOnline);
      window.addEventListener('storage', onStorage);
      void sync();
      return () => {
        clearInterval(timer);
        clearTimeout(sendTimer);
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('online', onOnline);
        window.removeEventListener('storage', onStorage);
      };
    },

    enter(playerId, hole, strokes) {
      const before = current();
      if (!before || !cardOf(before.link)) return;
      save(withStroke(before, { playerId, hole, strokes }, Date.now()));
      publish();
      clearTimeout(sendTimer);
      sendTimer = setTimeout(() => void sync(), SEND_DELAY_MS);
    },

    showHole(hole) {
      const before = current();
      if (!before) return;
      save({ ...before, hole });
      publish();
    },

    closeNotice(notice) {
      const before = current();
      if (!before) return;
      save(withoutNotice(before, notice));
      publish();
    },

    sync,

    async deliver(playerIds) {
      // The card is locked when it is delivered, so every stroke goes first.
      // Compared with what the page has shown: a sync under way may know more.
      const shown = snapshot.stored;
      await sync();
      if (!shown || contact !== 'ok' || !stored || stored.waiting.length > 0) return 'failed';
      // Another number, or a stroke dropped, just now: not the card the player said yes to.
      if (
        (stored.dropped ?? 0) > (shown.dropped ?? 0) ||
        numbersOn(stored, playerIds) !== numbersOn(shown, playerIds)
      ) {
        return 'refused';
      }
      try {
        const response = await call('/lever', { playerIds });
        if (response.ok) {
          takeLink((response.answer() as DeliverAnswer).link);
          publish();
          return 'delivered';
        }
        if (response.status === 404 || response.status === 409) {
          takeLink(response.answer() as LinkState);
          publish();
        }
        return 'failed';
      } catch {
        return 'failed';
      }
    },
  };
}
