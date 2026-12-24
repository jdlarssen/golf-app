/**
 * What the organiser sees about each group's scoring link (#3174). Shared with the app.
 */

/** A link that works. `url` holds the key: give it to the organiser only. */
export type ActiveLink = { url: string; createdAt: string };

/**
 * A hole whose number came through the link. `clientUpdatedAt` is the stroke's own
 * clock: the app marks its number only while it is that very stroke, so a
 * correction loses the mark at once, also without a network.
 */
export type LinkStroke = { userId: string; hole: number; clientUpdatedAt: string };

export type ScoringLinkGroup = {
  gameId: string;
  /** «Gruppe 1», or null. */
  group: string | null;
  /** The round has started, so strokes can be entered. */
  active: boolean;
  finished: boolean;
  /** The caller made the round, so its page has the start button. A club admin who did not, cannot start it. */
  canStart: boolean;
  /** First names, in the card's order. */
  players: string[];
  /** Null when no link works: never made, or turned off. */
  link: ActiveLink | null;
  /** The group has had a link, also when none works now. */
  hadLink: boolean;
  /** Also after the link is turned off: the strokes stay. */
  linkStrokes: LinkStroke[];
  /** The first hole where a player has no stroke. The last hole when none is missing. */
  nextHole: number;
};
