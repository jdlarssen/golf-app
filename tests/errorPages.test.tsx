import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { ComponentType, ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ErrorBoundary } from 'next/dist/client/components/error-boundary';
import {
  AppRouterContext,
  type AppRouterInstance,
} from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ErrorInfo } from 'next/error';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SPECTATE_POLL_INTERVAL_MS } from '@/app/[locale]/spectate/[token]/useSpectatePolling';
import noMessages from '@/messages/no.json';

/**
 * «Prøv igjen» on every error page under `app/`. Each page is drawn by Next's
 * own error boundary, so it gets the props Next really passes, under the names
 * the installed version uses. The pages are read from the folder: a new
 * `error.tsx` is tested from the day it is made.
 */
const APP = path.resolve(__dirname, '../app');
const pages = readdirSync(APP, { recursive: true, encoding: 'utf8' })
  .filter((file) => /^(global-error|error)\.tsx$/.test(path.basename(file)))
  .sort();

const refresh = vi.fn();
const router: AppRouterInstance = {
  refresh,
  back: vi.fn(),
  forward: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
  bfcacheId: '0',
};

let broken = true;
function Page(): ReactNode {
  if (broken) throw new Error('the read failed');
  return <p>the page is back</p>;
}

async function openBroken(file: string) {
  const page: { default: ComponentType<ErrorInfo> } = await import(path.join(APP, file));
  render(
    <AppRouterContext.Provider value={router}>
      <ErrorBoundary errorComponent={page.default}>
        <Page />
      </ErrorBoundary>
    </AppRouterContext.Provider>,
  );
  expect(screen.getByTestId('error-screen')).toBeInTheDocument();
}

beforeEach(() => {
  broken = true;
  refresh.mockClear();
  // React and the pages log the error they caught.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('error pages', () => {
  it('finds the pages', () => {
    expect(pages).toContain('global-error.tsx');
    expect(pages).toContain('[locale]/error.tsx');
    expect(pages).toContain('[locale]/games/[id]/error.tsx');
  });

  it.each(pages)('%s: «Prøv igjen» fetches the page again and shows it', async (file) => {
    await openBroken(file);
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: noMessages.error.retry }));
    expect(refresh).toHaveBeenCalledOnce();
    expect(await screen.findByText('the page is back')).toBeInTheDocument();
  });

  it('the big screen fetches the page again by itself', async () => {
    vi.useFakeTimers();
    await openBroken('[locale]/spectate/[token]/tv/error.tsx');
    act(() => void vi.advanceTimersByTime(SPECTATE_POLL_INTERVAL_MS));
    expect(refresh).toHaveBeenCalledTimes(1);

    broken = false;
    act(() => void window.dispatchEvent(new Event('online')));
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(screen.getByText('the page is back')).toBeInTheDocument();
  });
});
