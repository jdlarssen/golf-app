/**
 * What the scoring link's page and its routes say to each other (#3174). Only
 * names and strokes for one group: no e-mail, no handicap, no surname unless
 * two in the group share a first name.
 */

export type LinkStroke = {
  strokes: number;
  /** `client_updated_at` on the server, ISO. The newest one wins. */
  at: string;
};

export type LinkPlayer = {
  id: string;
  name: string;
  isGuest: boolean;
  delivered: boolean;
  /** The player's own par per hole; index 0 is hole 1. */
  pars: number[];
  /** By hole number. A hole without strokes is left out. */
  strokes: Record<number, LinkStroke>;
};

/** What the group plays on a hole. The first two share a ball within the team. */
export type LinkGame = 'foursomes' | 'greensome' | 'bestBall' | 'singles';

export type LinkTeam = {
  /** The cup team, «Furu». */
  name: string;
  /** The player whose row has the team's strokes where the team shares a ball. */
  ownerId: string;
  playerIds: string[];
};

export type LinkCard = {
  /** The round card's game id: the same card behind an old and a new link. */
  id: string;
  cupName: string;
  /** «Gruppe 1», or null. */
  group: string | null;
  /** ISO, and the zone the round is played in. */
  teeOffAt: string | null;
  timezone: string;
  /** Stroke index per hole; index 0 is hole 1. */
  strokeIndexes: number[];
  players: LinkPlayer[];
  /** Missing, like `holeGames`, on a card a phone kept from before there was team ball. */
  teams?: LinkTeam[];
  /** The games on each hole; index 0 is hole 1. */
  holeGames?: LinkGame[][];
};

export type LinkState =
  | { state: 'link_off' }
  | { state: 'finished' }
  | { state: 'not_started'; card: LinkCard }
  | { state: 'active'; card: LinkCard };

/** One stroke on its way to the server. */
export type StrokeEntry = { playerId: string; hole: number; strokes: number; at: string };

/** The answers of `save_scoring_link_strokes` (0275), one per stroke. */
export const STROKE_OUTCOMES = [
  'saved',
  'newer_exists',
  'link_off',
  'not_started',
  'finished',
  'not_in_group',
  'locked',
  'bad_hole',
  'bad_strokes',
] as const;
export type StrokeOutcome = (typeof STROKE_OUTCOMES)[number];

export type SaveStrokesAnswer = {
  outcomes: { playerId: string; hole: number; outcome: StrokeOutcome }[];
  link: LinkState;
};

export type DeliverAnswer = { delivered: string[]; link: LinkState };

/** One call saves at most this many strokes: a full card for four players. */
export const MAX_STROKES_PER_CALL = 72;
