/**
 * Keeps the page itself on the phone (#3174), so it opens again without
 * network. The first visit loads before the service worker is in charge, and
 * nothing it fetched is kept. Fetching the page and its files once more puts
 * them in the worker's cache (`/foring` is on its list, public/sw.js).
 *
 * The page's HTML has no names, strokes or key in it: those come from
 * `/api/foring`, which the worker never touches.
 *
 * Does nothing where there is no service worker: in development, and in the
 * browser inside some chat apps.
 */
export function keepOfflineCopy(): () => void {
  const worker = navigator.serviceWorker;
  if (!worker) return () => {};

  const fetchAgain = () => {
    const files = performance
      .getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((name) => name.startsWith(`${window.location.origin}/_next/`));
    void Promise.allSettled([
      fetch(window.location.pathname, { headers: { accept: 'text/html' } }),
      ...[...new Set(files)].map((file) => fetch(file)),
    ]);
  };

  if (worker.controller) fetchAgain();
  // A first visit gets its worker here, and a new worker starts with an empty cache.
  worker.addEventListener('controllerchange', fetchAgain);
  return () => worker.removeEventListener('controllerchange', fetchAgain);
}
