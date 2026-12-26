import type { LinkCard, LinkState, LinkStroke, SaveStrokesAnswer, StrokeEntry, StrokeOutcome } from './types';

/**
 * What the scoring link's page keeps on the phone (#3174): the group's card as
 * the server last gave it, and the strokes the server has not answered yet.
 *
 * It lives in localStorage under its own prefix, apart from the Dexie database
 * `'golf-app'`, which belongs to a signed-in user and is emptied at sign-out.
 * A phone that opens a link may have either, both or none.
 *
 * Pure functions, plus the reads and writes of one entry.
 */

const PREFIX = 'torny-foring:';

export type StoredLink = {
  version: 1;
  /** The round card's id, kept when the server stops giving the card out. */
  cardId: string | null;
  link: LinkState;
  /** At most one per player and hole. */
  waiting: StrokeEntry[];
  /** Strokes the server refused because the card was delivered by then. */
  notSaved: number;
  /** The phone's strokes that lost to a newer, different one from somebody else. */
  replaced?: { playerId: string; hole: number }[];
  /** The hole the page showed last. */
  hole: number | null;
};

const sameSlot = (a: { playerId: string; hole: number }, b: { playerId: string; hole: number }) =>
  a.playerId === b.playerId && a.hole === b.hole;

export function cardOf(link: LinkState): LinkCard | null {
  return 'card' in link ? link.card : null;
}

/** The card as the server gave it. What waits on the phone stays. */
export function withLink(stored: StoredLink | null, link: LinkState): StoredLink {
  return {
    version: 1,
    cardId: cardOf(link)?.id ?? stored?.cardId ?? null,
    link,
    waiting: stored?.waiting ?? [],
    notSaved: stored?.notSaved ?? 0,
    ...(stored?.replaced && { replaced: stored.replaced }),
    hole: stored?.hole ?? null,
  };
}

/** The stroke to show: the one that waits, else the server's. */
export function strokeOn(stored: StoredLink, playerId: string, hole: number): LinkStroke | null {
  const waiting = stored.waiting.find((entry) => sameSlot(entry, { playerId, hole }));
  if (waiting) return waiting;
  const player = cardOf(stored.link)?.players.find((candidate) => candidate.id === playerId);
  return player?.strokes[hole] ?? null;
}

/**
 * Puts a stroke in the queue. The stamp is the phone's clock, and always later
 * than the stroke it replaces: the newest stamp wins, and a phone whose clock is
 * slow must still be able to correct a number it can see.
 */
export function withStroke(
  stored: StoredLink,
  entry: { playerId: string; hole: number; strokes: number },
  nowMs: number,
): StoredLink {
  const replaces = strokeOn(stored, entry.playerId, entry.hole);
  const after = replaces ? Date.parse(replaces.at) + 1 : 0;
  return {
    ...stored,
    waiting: [
      ...stored.waiting.filter((other) => !sameSlot(other, entry)),
      { ...entry, at: new Date(Math.max(nowMs, after)).toISOString() },
    ],
    notSaved: 0,
    ...(stored.replaced && { replaced: stored.replaced.filter((slot) => !sameSlot(slot, entry)) }),
  };
}

/** The round is not open: the stroke stays on the phone in case it opens again. */
const KEEP_WAITING: readonly StrokeOutcome[] = ['link_off', 'not_started', 'finished'];
const TAKEN: readonly StrokeOutcome[] = ['saved', 'newer_exists'];

/**
 * After an answer: every stroke the server has decided on leaves the queue. A
 * stroke changed again while the call was out has a new stamp, and stays.
 */
export function withAnswer(
  stored: StoredLink,
  sent: readonly StrokeEntry[],
  answer: SaveStrokesAnswer,
): StoredLink {
  const decided = sent.flatMap((entry) => {
    const found = answer.outcomes.find((outcome) => sameSlot(entry, outcome));
    return found && !KEEP_WAITING.includes(found.outcome) ? [{ entry, outcome: found.outcome }] : [];
  });
  const waiting = stored.waiting.filter(
    (entry) => !decided.some(({ entry: done }) => sameSlot(entry, done) && entry.at === done.at),
  );
  const players = cardOf(answer.link)?.players;
  const lost = decided.flatMap(({ entry: { playerId, hole, strokes }, outcome }) => {
    // Changed again while the call was out: that number is still on its way.
    if (outcome !== 'newer_exists' || waiting.some((entry) => sameSlot(entry, { playerId, hole }))) return [];
    const theirs = players?.find((player) => player.id === playerId)?.strokes[hole]?.strokes;
    return theirs !== undefined && theirs !== strokes ? [{ playerId, hole }] : [];
  });
  const replaced = [...(stored.replaced ?? []).filter((slot) => !lost.some((other) => sameSlot(slot, other))), ...lost];
  return {
    ...withLink(stored, answer.link),
    ...(replaced.length > 0 && { replaced }),
    waiting,
    notSaved: stored.notSaved + decided.filter(({ outcome }) => !TAKEN.includes(outcome)).length,
  };
}

/**
 * Joins two queues for the same card. The newest stamp wins each slot, also
 * over what the server has: a stroke it already knows does not wait again.
 */
export function withWaitingFrom(stored: StoredLink, other: readonly StrokeEntry[]): StoredLink {
  const newer = other.filter((entry) => {
    const own = strokeOn(stored, entry.playerId, entry.hole);
    return !own || Date.parse(own.at) < Date.parse(entry.at);
  });
  return {
    ...stored,
    waiting: [
      ...stored.waiting.filter((entry) => !newer.some((candidate) => sameSlot(candidate, entry))),
      ...newer,
    ],
  };
}

// ── One entry in localStorage ───────────────────────────────────────────────

export function readStoredLink(storage: Storage, key: string): StoredLink | null {
  return parse(storage.getItem(PREFIX + key));
}

export function writeStoredLink(storage: Storage, key: string, stored: StoredLink): void {
  storage.setItem(PREFIX + key, JSON.stringify(stored));
}

function parse(raw: string | null): StoredLink | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as StoredLink;
    return value.version === 1 ? value : null;
  } catch {
    return null;
  }
}

/**
 * The organiser made a new link while strokes waited under the old one. Opened
 * on the same phone, the new link takes them over, so they are not lost. The
 * old entry goes once `save` has kept them; until then `isAnswered` keeps out
 * the strokes this page has already had an answer for.
 */
export function takeOverFromOldLinks(
  storage: Storage,
  key: string,
  stored: StoredLink,
  save: (next: StoredLink) => boolean,
  isAnswered: (entry: StrokeEntry) => boolean = () => false,
): StoredLink {
  if (!stored.cardId) return stored;
  const oldKeys: string[] = [];
  let next = stored;
  for (let i = 0; i < storage.length; i++) {
    const name = storage.key(i);
    if (!name?.startsWith(PREFIX) || name === PREFIX + key) continue;
    const old = parse(storage.getItem(name));
    if (old?.cardId !== stored.cardId) continue;
    oldKeys.push(name);
    next = withWaitingFrom(next, old.waiting.filter((entry) => !isAnswered(entry)));
  }
  if (oldKeys.length === 0) return stored;
  if (!save(next)) return next;
  oldKeys.forEach((name) => storage.removeItem(name));
  return next;
}
