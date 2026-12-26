'use client';

import { Fragment, useState, type ReactNode } from 'react';

/**
 * Starts the edit form over when the round, or a player it opened with, has changed: Next keeps
 * the page alive, hidden. A new sign-up does not: what was typed stands, and a save leaves them be.
 */
export function StoredRound({ game, players, children }: { game: string; players: Record<string, string>; children: ReactNode }) {
  const keyFor = (ids: string[]) => JSON.stringify([game, ids.map((id) => players[id])]);
  const now = Object.keys(players);
  const [opened, setOpened] = useState({ ids: now, key: keyFor(now) });
  if (keyFor(opened.ids) !== opened.key) setOpened({ ids: now, key: keyFor(now) });
  return <Fragment key={opened.key}>{children}</Fragment>;
}
