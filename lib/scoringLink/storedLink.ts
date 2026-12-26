import { rowOwner, rowsOn } from './cardRows';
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

/** A stroke with the name the row had, for when the server stops giving the card out. */
export type NamedStroke = StrokeEntry & { name: string };

export type StoredLink = {
  version: 1;
  /** The round card's id, kept when the server stops giving the card out. */
  cardId: string | null;
  link: LinkState;
  /** At most one per player and hole. */
  waiting: StrokeEntry[];
  /** Strokes the server refused, nearly always because the card was delivered by then. Zero when the notice is closed. */
  notSaved: number;
  /** The same strokes. Fewer than `notSaved` on a card kept from before they were remembered. */
  refused?: NamedStroke[];
  /** The last number entered on this phone, per player and hole. `replacedStrokes` compares them with the card. */
  entered?: NamedStroke[];
  /** Holes whose strokes were dropped after a change of the round. `redoHoles` has those that still lack a number. */
  redo?: number[];
  /** Grows each time a stroke is dropped, so a tap on deliver can tell. */
  dropped?: number;
  /** The hole the page showed last. */
  hole: number | null;
};

const sameSlot = (a: StrokeEntry, b: { playerId: string; hole: number }) =>
  a.playerId === b.playerId && a.hole === b.hole;

export function cardOf(link: LinkState): LinkCard | null {
  return 'card' in link ? link.card : null;
}

/** Whose row has each player's strokes on a hole. */
const ballsOn = (card: LinkCard, hole: number) =>
  card.players.map(({ id }) => `${id}:${rowOwner(card, id, hole)}`).sort().join();

const nameOn = (card: LinkCard | null, { playerId, hole }: StrokeEntry) =>
  (card && rowsOn(card, hole).find((row) => row.ownerId === playerId)?.name) ?? '';

const union = (a: readonly number[] = [], b: readonly number[]) => [...new Set([...a, ...b])].sort((x, y) => x - y);

/**
 * The card as the server gave it. What waits on the phone stays, unless a new
 * card has other balls on the hole: the number would be saved for someone else.
 * A swap keeps the card's id, and there only the one who went out is dropped.
 */
export function withLink(stored: StoredLink | null, link: LinkState): StoredLink {
  const card = cardOf(link);
  const before = stored && cardOf(stored.link);
  const stands = ({ playerId, hole }: StrokeEntry) => {
    if (!card) return true;
    if (card.id === stored?.cardId) return card.players.some((player) => player.id === playerId);
    return before !== null && ballsOn(before, hole) === ballsOn(card, hole);
  };
  const dropped = (stored?.waiting ?? []).filter((entry) => !stands(entry)).map((entry) => entry.hole);
  const waiting = (stored?.waiting ?? []).filter(stands);
  const entered = (stored?.entered ?? []).filter(stands);
  return {
    version: 1,
    cardId: card?.id ?? stored?.cardId ?? null,
    link,
    waiting,
    entered: [
      ...entered,
      // A card kept from before the names were.
      ...waiting
        .filter((entry) => !entered.some((other) => sameSlot(other, entry)))
        .map((entry) => ({ ...entry, name: nameOn(before, entry) })),
    ],
    refused: stored?.refused ?? [],
    redo: union(stored?.redo, dropped),
    dropped: (stored?.dropped ?? 0) + dropped.length,
    notSaved: stored?.notSaved ?? 0,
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
 * Numbers entered on this phone that the card no longer has (#1611 is the same
 * rule in the app): somebody entered another one, or emptied the hole.
 */
export function replacedStrokes(stored: StoredLink): (NamedStroke & { now: number | null })[] {
  const card = cardOf(stored.link);
  if (!card) return [];
  return (stored.entered ?? []).flatMap((entry) => {
    const now = strokeOn(stored, rowOwner(card, entry.playerId, entry.hole), entry.hole)?.strokes ?? null;
    return now === entry.strokes ? [] : [{ ...entry, now }];
  });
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
  const stamped = { ...entry, at: new Date(Math.max(nowMs, after)).toISOString() };
  // What the phone tells is per row: a team's row may have had another owner.
  const card = cardOf(stored.link);
  const owner = (playerId: string) => (card ? rowOwner(card, playerId, entry.hole) : playerId);
  const otherRows = (told: NamedStroke[] = []) =>
    told.filter((other) => other.hole !== entry.hole || owner(other.playerId) !== owner(entry.playerId));
  const refused = otherRows(stored.refused);
  return {
    ...stored,
    waiting: [...stored.waiting.filter((other) => !sameSlot(other, entry)), stamped],
    entered: [...otherRows(stored.entered), { ...stamped, name: nameOn(card, stamped) }],
    refused,
    notSaved: stored.notSaved - ((stored.refused?.length ?? 0) - refused.length),
  };
}

/** Somebody has read the notice and closed it. */
export function withoutNotice(stored: StoredLink, notice: 'refused' | 'replaced'): StoredLink {
  if (notice === 'refused') return { ...stored, notSaved: 0, refused: [] };
  const replaced = replacedStrokes(stored);
  return { ...stored, entered: stored.entered?.filter((entry) => !replaced.some((other) => sameSlot(other, entry))) };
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
  const next = withLink(stored, answer.link);
  // Refused because the player is off the card: nothing is locked, and the hole
  // is to be entered again.
  const players = cardOf(answer.link)?.players;
  const refused = decided.filter(({ outcome }) => !TAKEN.includes(outcome));
  const gone = refused.filter(
    ({ entry, outcome }) => outcome === 'not_in_group' || players?.every((player) => player.id !== entry.playerId),
  );
  const isIn = (list: { entry: StrokeEntry }[], stroke: StrokeEntry) =>
    list.some(({ entry }) => sameSlot(entry, stroke) && entry.at === stroke.at);
  // Not worth telling: the card has the number already, or a newer one waits.
  const locked = refused.filter(
    (item) =>
      !gone.includes(item) &&
      players?.find((player) => player.id === item.entry.playerId)?.strokes[item.entry.hole]?.strokes !==
        item.entry.strokes,
  );
  const waiting = next.waiting.filter((entry) => !isIn(decided, entry));
  const toldBefore = next.refused ?? [];
  const newerThan = (entry: StrokeEntry) => (other: StrokeEntry) => sameSlot(other, entry) && other.at > entry.at;
  const told = locked
    .filter(({ entry }) => ![...waiting, ...toldBefore].some(newerThan(entry)))
    .map(({ entry }) => ({
      ...entry,
      name: stored.entered?.find((other) => sameSlot(other, entry))?.name ?? nameOn(cardOf(stored.link), entry),
    }));
  const kept = toldBefore.filter((old) => !told.some((entry) => sameSlot(entry, old)));
  return {
    ...next,
    waiting,
    entered: next.entered?.filter((entry) => !isIn([...gone, ...locked], entry)),
    refused: [...kept, ...told],
    redo: union(next.redo, gone.map(({ entry }) => entry.hole)),
    dropped: (next.dropped ?? 0) + gone.length,
    notSaved: stored.notSaved + told.length - (toldBefore.length - kept.length),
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

/** What an old link on the phone still had to tell. The newest number entered wins, as in the queue. */
function withNoticesFrom(stored: StoredLink, old: StoredLink): StoredLink {
  const [own = [], theirs = []] = [stored.entered, old.entered];
  const refused = (old.refused ?? []).filter(
    (entry) => !stored.refused?.some((other) => sameSlot(other, entry) && other.at === entry.at),
  );
  const newer = theirs.filter((entry) => !own.some((other) => sameSlot(other, entry) && other.at >= entry.at));
  return {
    ...stored,
    entered: [...own.filter((entry) => !newer.some((other) => sameSlot(other, entry))), ...newer],
    refused: [...(stored.refused ?? []), ...refused],
    notSaved: stored.notSaved + refused.length,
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
    next = withNoticesFrom(withWaitingFrom(next, old.waiting.filter((entry) => !isAnswered(entry))), old);
  }
  if (oldKeys.length === 0) return stored;
  if (!save(next)) return next;
  oldKeys.forEach((name) => storage.removeItem(name));
  return next;
}
