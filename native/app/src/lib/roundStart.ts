/**
 * K7-5 (#3042): when a round began. One rule for the ticket, the diary and the
 * year: the start (`games.started_at`), else the planned tee-off, else the end.
 * Same order as `roundStart` in `lib/games/fullCourseHandicapBackfill.ts`. A
 * round the organiser started on Thursday must not read «Friday» because the
 * plan said so.
 *
 * `startedAt` and `endedAt` are optional: a bundle cached by an older app has
 * neither, and a caller that has no business with the end time (the ticket)
 * leaves it out.
 */
export function roundStartIso(game: {
  startedAt?: string | null;
  scheduledTeeOffAt: string | null;
  endedAt?: string | null;
}): string | null {
  return game.startedAt ?? game.scheduledTeeOffAt ?? game.endedAt ?? null;
}
