import { isUuid } from '@/lib/url/isUuid';
import { isRoundMatchType, type RoundGroup, type RoundMatch, type RoundSetup } from './roundBuild';

/** More than any club cup needs, and a limit to what one body can ask for. */
const MAX_GAMES = 1200;
const MAX_ID_LENGTH = 100;

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isPoints = (value: unknown): value is number | null => value === null || isNumber(value);

function parseIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 4) return null;
  return value.every((id): id is string => typeof id === 'string' && isUuid(id)) ? [...value] : null;
}

function parseMatch(raw: unknown): RoundMatch | null {
  if (!isObject(raw) || !isObject(raw.holes)) return null;
  const { id, type, winPoints, tiePoints, allowancePct } = raw;
  const { from, to } = raw.holes;
  if (typeof id !== 'string' || id === '' || id.length > MAX_ID_LENGTH) return null;
  if (!isRoundMatchType(type) || !isNumber(from) || !isNumber(to)) return null;
  if (!isPoints(winPoints) || !isPoints(tiePoints) || !isNumber(allowancePct)) return null;
  return { id, type, holes: { from, to }, winPoints, tiePoints, allowancePct };
}

function parseGroup(raw: unknown, matches: readonly RoundMatch[]): RoundGroup | null {
  if (!isObject(raw) || !Array.isArray(raw.players) || raw.players.length > 4 || !isObject(raw.sides)) return null;
  const players: { userId: string; team: 1 | 2 }[] = [];
  for (const player of raw.players as unknown[]) {
    if (!isObject(player) || typeof player.userId !== 'string' || !isUuid(player.userId)) return null;
    if (player.team !== 1 && player.team !== 2) return null;
    players.push({ userId: player.userId, team: player.team });
  }
  const sides: Record<string, { side1: string[]; side2: string[] }> = {};
  for (const { id } of matches) {
    // A match with no sides is for the rule to explain, not a broken body.
    const own = Object.hasOwn(raw.sides, id) ? raw.sides[id] : undefined;
    if (own === undefined) continue;
    const side1 = isObject(own) ? parseIds(own.side1) : null;
    const side2 = isObject(own) ? parseIds(own.side2) : null;
    if (!side1 || !side2) return null;
    sides[id] = { side1, side2 };
  }
  return { players, sides };
}

function parseTeamBall(raw: unknown): RoundSetup['teamBall'][number] | null {
  if (!isObject(raw) || !isNumber(raw.from) || !isNumber(raw.to)) return null;
  if (raw.format !== 'greensome_matchplay' && raw.format !== 'foursomes_matchplay') return null;
  return { from: raw.from, to: raw.to, format: raw.format };
}

function parseList<T>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > MAX_GAMES) return null;
  const items: T[] = [];
  for (const raw of value) {
    const item = parse(raw);
    if (item === null) return null;
    items.push(item);
  }
  return items;
}

/**
 * The setup in the body of `POST /api/cup/{id}/generate` (#3174), or `null`
 * when it is not shaped as one. The rules, with a sentence for each, are
 * `validateRoundSetup`'s.
 */
export function parseRoundSetup(value: unknown): RoundSetup | null {
  if (!isObject(value)) return null;
  const teamBall = parseList(value.teamBall, parseTeamBall);
  const matches = parseList(value.matches, parseMatch);
  if (!teamBall || !matches) return null;
  if (new Set(matches.map((m) => m.id)).size !== matches.length) return null;
  const groups = parseList(value.groups, (raw) => parseGroup(raw, matches));
  if (!groups || groups.length * matches.length > MAX_GAMES) return null;
  return { teamBall, matches, groups };
}
