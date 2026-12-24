/**
 * The key in a scoring link (#3174): `tornygolf.no/foring#<key>`.
 *
 * The key sits after `#`, so the browser never sends it in the address: it is
 * in no server log and in no Referer. The page sends it to our own routes in
 * the `Authorization` header. The key is a secret: never log it, and never put
 * it in an error message, a path or a query.
 *
 * Pure and client-safe. `newLinkKey` lives in `manageLinks.ts` (server).
 */

export const SCORING_LINK_PATH = '/foring';

/** 20 random bytes (160 bits) as base64url. The CHECK in 0275 says the same. */
export const LINK_KEY_BYTES = 20;
const LINK_KEY_SHAPE = /^[A-Za-z0-9_-]{27}$/;

export function isLinkKey(value: unknown): value is string {
  return typeof value === 'string' && LINK_KEY_SHAPE.test(value);
}

/** The key in `location.hash`, or null when there is none of the right shape. */
export function linkKeyFromHash(hash: string): string | null {
  const key = hash.replace(/^#/, '');
  return isLinkKey(key) ? key : null;
}

/** The key a request carries in `Authorization: Bearer <key>`, or null. */
export function linkKeyFromHeader(authorization: string | null): string | null {
  const match = /^Bearer (\S+)$/.exec(authorization ?? '');
  return match && isLinkKey(match[1]) ? match[1] : null;
}
