// K11-2a (#3042): køen slik `useQueueGate` leser den, for testene av skjermene
// med køsperre. Testen eier innholdet; resten av datalaget er det ekte:
//
//   jest.mock('../data/db', () => require('../test/queueGateMock').queueDbMock());
//   jest.mock('../data/syncWorker', () => require('../test/queueGateMock').drainMock());
//
// Tømmingen er en no-op her, så et slag testen legger i køen, blir liggende til
// testen fjerner det selv (`resetQueue`).
 
import type { SyncQueueItem, TeeShotQueueItem } from '../data/db';

export const mockQueueState: { strokes: SyncQueueItem[]; teeShots: TeeShotQueueItem[] } = {
  strokes: [],
  teeShots: [],
};

/** Siste tømming som ble ferdig, slik `getLastDrain` svarer. */
let lastDrain: { at: string } | null = null;

/** En tømming er ferdig nå (`getLastDrain().at`). */
export function markDrained(): void {
  lastDrain = { at: new Date().toISOString() };
}

export function resetQueue(): void {
  mockQueueState.strokes = [];
  mockQueueState.teeShots = [];
  lastDrain = null;
}

/** Det ekte `data/db`, med de to kø-lesingene byttet ut. */
export function queueDbMock(): Record<string, unknown> {
  return {
    ...jest.requireActual('../data/db'),
    listQueue: jest.fn(async () => mockQueueState.strokes),
    listTeeShotQueue: jest.fn(async () => mockQueueState.teeShots),
  };
}

/** `drainQueue` som ikke rører køen, men melder seg ferdig (`getLastDrain`). */
export function drainMock(): { drainQueue: jest.Mock; getLastDrain: jest.Mock } {
  return {
    drainQueue: jest.fn(async () => {
      markDrained();
      return { pushed: 0, rejected: 0, errored: 0, abandoned: 0 };
    }),
    getLastDrain: jest.fn(() => lastDrain),
  };
}

/** Et slag som venter: nøkkelen er `${gameId}:${userId}:${hull}`. */
export function queuedStroke(scoreId: string, overrides: Partial<SyncQueueItem> = {}): SyncQueueItem {
  return {
    id: scoreId,
    scoreId,
    attemptCount: 0,
    lastError: null,
    createdAt: '2026-12-05T10:00:00.000Z',
    abandonedAt: null,
    dismissedAt: null,
    ...overrides,
  };
}
