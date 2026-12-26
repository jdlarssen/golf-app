'use client';

// #3209: Byttelag on the hole page, computed on the phone like the minicup
// (`useMiniCupHole`): a level hole moves its point before the strokes are synced.

import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslations } from 'next-intl';
import {
  mixedRoundHoleLine,
  mixedRoundMissingScoreHint,
  mixedRoundSeatLine,
  type MixedRoundT,
} from '@/lib/leaderboard/mixedRoundText';
import { computeMixedRound, mixedRoundStrokesOnHole, type MixedRoundInput } from '@/lib/scoring/modes/mixedRound';
import { localDb } from '@/lib/sync/db';
import { latestStrokes, type MiniCupHole, type MiniCupStrokeRow } from './useMiniCupHole';

/** What the server sends: everything the engine needs, or that it cannot read the setup. */
export type MixedRoundHoleProps =
  | { setup: 'unknown' }
  | {
      setup: 'known';
      config: unknown;
      players: MixedRoundInput['players'];
      withdrawnUserIds: readonly string[];
      holes: MixedRoundInput['holes'];
      strokes: MiniCupStrokeRow[];
      /** Short names by user id. */
      names: Record<string, string>;
    };

export type MixedRoundHole = MiniCupHole & {
  /** Under the players while somebody lacks a score. */
  hint: string | null;
  /** Nobody can enter strokes: only the setup knows whether a player has their own ball. */
  locked: boolean;
};

/** `null` when the game is not Byttelag. */
export function useMixedRoundHole(args: {
  mixedRound: MixedRoundHoleProps | null;
  gameId: string;
  myUserId: string;
  currentHole: number;
  standingsHidden: boolean;
}): MixedRoundHole | null {
  const { mixedRound, gameId, myUserId, currentHole, standingsHidden } = args;
  const t = useTranslations('mixedRound');
  const tCup = useTranslations('miniCup');
  const active = mixedRound?.setup === 'known';
  const local = useLiveQuery(
    () => (active ? localDb.scores.where('gameId').equals(gameId).toArray() : []),
    [gameId, active],
  );
  const round = useMemo(() => {
    if (mixedRound?.setup !== 'known') return null;
    const rows = latestStrokes([...mixedRound.strokes, ...(local ?? [])]);
    const { players, withdrawnUserIds, holes } = mixedRound;
    const scores = rows.map((r) => ({ userId: r.userId, holeNumber: r.holeNumber, gross: r.strokes }));
    return { rows, result: computeMixedRound(mixedRound.config, { players, withdrawnUserIds, holes, scores }) };
  }, [mixedRound, local]);

  if (mixedRound === null) return null;
  if (mixedRound.setup === 'unknown' || round === null) {
    return {
      line: { title: tCup('unknownSetupWeb'), sub: null, side: null },
      seatLine: () => null,
      strokes: () => null,
      hint: null,
      locked: true,
    };
  }
  const { rows, result } = round;
  const plain: MixedRoundT = (key, values) => t(key as Parameters<typeof t>[0], values);
  const text = {
    t: plain,
    nameOf: (userId: string) => mixedRound.names[userId] ?? '',
    hasScore: (userId: string) =>
      rows.some((r) => r.userId === userId && r.holeNumber === currentHole && r.strokes !== null),
    holeNumber: currentHole,
  };
  return {
    line: mixedRoundHoleLine(result, { ...text, userId: myUserId, standingsHidden }),
    seatLine: (userId) => mixedRoundSeatLine(result, { ...text, userId, viewerId: myUserId }),
    strokes: (userId) => mixedRoundStrokesOnHole(result, userId, currentHole),
    hint: mixedRoundMissingScoreHint(result, { ...text, userId: myUserId }),
    locked: false,
  };
}
