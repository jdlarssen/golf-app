/**
 * #3192: a request to join a game that somebody else than the player turned
 * down. That rejection stands, and the row is what says so: nobody on the team
 * deletes it, and neither does the player's own withdrawal. A no from the
 * player is theirs, and that row may go.
 *
 * The rule's one home, as a check on a row that is read and as a filter for a
 * write. `decided_by_user_id` is null when nobody is named (the round started),
 * so whoever turns a request down for others writes null or their own id.
 */
export function wasTurnedDown(row: {
  user_id: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  decided_by_user_id: string | null;
}): boolean {
  return row.status === 'rejected' && row.decided_by_user_id !== row.user_id;
}

/**
 * The organiser said no: turned down, and somebody else than the player is
 * named. Narrower than `wasTurnedDown`, where nobody named counts too, because
 * a round that started is no answer from the organiser.
 */
export function organiserSaidNo(row: Parameters<typeof wasTurnedDown>[0]): boolean {
  return wasTurnedDown(row) && row.decided_by_user_id !== null;
}

/** For `.or(…)` on a write to the player's own row: only a row that is not turned down. */
export function notTurnedDownFilter(userId: string): string {
  return `status.neq.rejected,decided_by_user_id.eq.${userId}`;
}
