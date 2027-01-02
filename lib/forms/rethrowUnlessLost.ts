import { unstable_isUnrecognizedActionError, unstable_rethrow } from 'next/navigation';

/**
 * For the catch around a server action in a form. Returns when the answer was
 * lost: what was sent may or may not be saved, and the form says so. Everything
 * else goes on: Next's own errors, such as a redirect, and a page that is older
 * than the server, where another try gives the same and the error page helps.
 */
export function rethrowUnlessLost(err: unknown): void {
  unstable_rethrow(err);
  if (unstable_isUnrecognizedActionError(err)) throw err;
}
