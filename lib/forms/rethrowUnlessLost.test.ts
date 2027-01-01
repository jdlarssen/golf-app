import { describe, expect, it, vi } from 'vitest';
import { redirect } from 'next/navigation';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { rethrowUnlessLost } from './rethrowUnlessLost';

// The real one: which errors are Next's own is the whole question.
vi.mock('next/navigation', async (importOriginal) => importOriginal());

describe('rethrowUnlessLost', () => {
  it('a lost answer stays with the form', () => {
    expect(() => rethrowUnlessLost(new TypeError('Failed to fetch'))).not.toThrow();
  });

  it('a redirect, and a page that is older than the server, go on', () => {
    const old = new UnrecognizedActionError('gone');
    expect(() => rethrowUnlessLost(old)).toThrow(old);
    let moved: unknown;
    try {
      redirect('/games/g1');
    } catch (err) {
      moved = err;
    }
    expect(() => rethrowUnlessLost(moved)).toThrow('NEXT_REDIRECT');
  });
});
