'use client';

// #3199: the minicup on the hole page. The match is computed on the phone from
// the server's strokes with this device's laid on top, so the line is right
// before the strokes are synced: hole 10 has no match until hole 9 is entered.

import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslations } from 'next-intl';
import {
  miniCupHoleLine,
  miniCupSeatLine,
  type MiniCupHoleLine,
  type MiniCupT,
} from '@/lib/leaderboard/miniCupText';
import { computeMiniCup, miniCupStrokesOnHole, type MiniCupInput } from '@/lib/scoring/modes/miniCup';
import { localDb } from '@/lib/sync/db';

export type MiniCupStrokeRow = {
  userId: string;
  holeNumber: number;
  strokes: number | null;
  clientUpdatedAt: string | null;
};

/** What the server sends: everything the engine needs, or that it cannot read the setup. */
export type MiniCupHoleProps =
  | { setup: 'unknown'; canEnterStrokes: boolean }
  | {
      setup: 'known';
      config: unknown;
      players: MiniCupInput['players'];
      holes: MiniCupInput['holes'];
      strokes: MiniCupStrokeRow[];
      /** Short names by user id. */
      names: Record<string, string>;
    };

export type MiniCupHole = {
  line: MiniCupHoleLine | null;
  seatLine: (userId: string) => string | null;
  /** The strokes a player gets in their match on this hole; `null` before it is set up. */
  strokes: (userId: string) => number | null;
};

/** One row per player and hole: the one entered last. */
export function latestStrokes(rows: readonly MiniCupStrokeRow[]): MiniCupStrokeRow[] {
  const latest = new Map<string, MiniCupStrokeRow>();
  const enteredAt = (row: MiniCupStrokeRow) => Date.parse(row.clientUpdatedAt ?? '') || 0;
  for (const row of rows) {
    const key = `${row.userId}:${row.holeNumber}`;
    const known = latest.get(key);
    if (!known || enteredAt(row) >= enteredAt(known)) latest.set(key, row);
  }
  return [...latest.values()];
}

/** `null` when the game is not a minicup. */
export function useMiniCupHole(args: {
  miniCup: MiniCupHoleProps | null;
  gameId: string;
  myUserId: string;
  currentHole: number;
}): MiniCupHole | null {
  const { miniCup, gameId, myUserId, currentHole } = args;
  const t = useTranslations('miniCup');
  const active = miniCup !== null;
  const local = useLiveQuery(
    () => (active ? localDb.scores.where('gameId').equals(gameId).toArray() : []),
    [gameId, active],
  );
  const result = useMemo(() => {
    if (miniCup?.setup !== 'known') return null;
    const rows = latestStrokes([...miniCup.strokes, ...(local ?? [])]);
    return computeMiniCup(miniCup.config, {
      players: miniCup.players,
      holes: miniCup.holes,
      scores: rows.map((r) => ({ userId: r.userId, holeNumber: r.holeNumber, gross: r.strokes })),
    });
  }, [miniCup, local]);

  if (miniCup === null) return null;
  if (miniCup.setup === 'unknown' || result === null) {
    const canEnter = miniCup.setup === 'unknown' && miniCup.canEnterStrokes;
    return {
      line: { title: t('unknownSetupWeb'), sub: canEnter ? t('unknownSetupBody') : null, side: null },
      seatLine: () => null,
      strokes: () => null,
    };
  }
  const plain: MiniCupT = (key, values) => t(key as Parameters<typeof t>[0], values);
  const text = { t: plain, nameOf: (userId: string) => miniCup.names[userId] ?? '', holeNumber: currentHole };
  return {
    line: miniCupHoleLine(result, { ...text, userId: myUserId }),
    seatLine: (userId) => miniCupSeatLine(result, { ...text, userId, viewerId: myUserId }),
    strokes: (userId) => miniCupStrokesOnHole(result, userId, currentHole),
  };
}
