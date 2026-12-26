import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { Activity } from 'react';
import type { Mock } from 'vitest';

// IMPORTANT: All mocks must be declared before importing the component under
// test, otherwise the module under test resolves the real implementations.

// The hole page's four Dexie live queries, mocked by name (#2226): each test
// sets what a hook returns, whatever order or how often HoleClient calls it.
// The glue inside the hooks is tested in holeLiveQueries.test.ts.
vi.mock('./holeLiveQueries', () => ({
  useHoleCards: vi.fn(),
  useMyScoredHoles: vi.fn(),
  useSiblingScoredHoles: vi.fn(),
  useLocalEntered: vi.fn(() => []),
  usePendingSyncCount: vi.fn(),
  useLastDeliveredRefusal: vi.fn(() => ''),
  // #2580: the tee-shot picker's rows (empty: nobody picked yet) and the
  // choices the sync gave up (none).
  useTeamTeeShots: vi.fn(() => []),
  useGivenUpTeeShotCount: vi.fn(() => 0),
  useGivenUpStrokeCount: vi.fn(() => 0),
}));

// When it refreshes is tested in TeeShotPicker.test.tsx.
vi.mock('./useRefreshOnRise', () => ({ useRefreshOnRise: vi.fn() }));

// #1611: the hole seed now goes through the shared server->local merge, which
// runs inside a real Dexie transaction. Mocked at the module boundary like
// writeScore — the merge's own semantics are covered by mergeServerScore.test.ts.
vi.mock('@/lib/sync/mergeServerScore', () => ({
  mergeServerScore: vi.fn().mockResolvedValue('applied'),
}));

vi.mock('@/lib/sync/currentUser', () => ({
  currentDeviceUserId: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/lib/sync/writeScore', () => ({
  writeScore: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/sync/writeTeeShot', () => ({
  writeTeeShot: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/sync/syncWorker', () => ({
  drainQueue: vi.fn().mockResolvedValue(undefined),
}));

// Wolf/BBB subscribe helpers open a real Supabase realtime channel, which
// throws in jsdom without env vars. HoleClient only calls them when
// gameMode is wolf/bingo_bango_bongo (#1058 needs wolf coverage for the
// missing-scores hint) — stub both so those modes render without a live
// Supabase client.
vi.mock('@/lib/wolf/subscribeWolfChoices', () => ({
  subscribeWolfChoices: vi.fn(() => () => {}),
}));

vi.mock('@/lib/bbb/subscribeBingoBangoBongo', () => ({
  subscribeBingoBangoBongo: vi.fn(() => () => {}),
}));

// The BBB and Wolf hole screens re-read their rows through the browser client
// (#1950, #2092).
vi.mock('@/lib/bbb/readBingoBangoBongoHoles', () => ({
  readBingoBangoBongoHoles: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/lib/wolf/setWolfChoice', () => ({
  setWolfChoice: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock('@/lib/wolf/readWolfChoices', () => ({
  readWolfChoices: vi.fn().mockResolvedValue([]),
}));

// #2283: the side-contest rows read the flight's reports through the browser
// client and save through a server action. The wiring has its own tests
// (HoleSideContests.test.tsx); here only where the rows stand on the page, so
// the hook answers from the server's snapshot and the actions are stubs.
vi.mock('./sideClaimActions', () => ({
  recordSideClaim: vi.fn().mockResolvedValue({ ok: true }),
  recordGirClaims: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock('./useSideClaims', () => ({
  useSideClaims: (
    _gameId: string,
    _hole: number,
    _need: unknown,
    initial: { failed: boolean; side?: unknown[]; gir?: unknown[] } | null,
  ) => ({
    side: initial?.failed ? undefined : initial?.side,
    gir: initial?.failed ? undefined : initial?.gir,
    failed: initial?.failed ?? false,
    refresh: async () => {},
    snapshotSeq: 0,
    startedSeq: () => 0,
  }),
}));

import { buildMiniCupConfig } from '@/lib/games/miniCup';
import { buildMixedRoundConfig } from '@/lib/games/mixedRound';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import { writeScore } from '@/lib/sync/writeScore';
import { clearUnsavedChoices } from '@/lib/choices/unsavedChoices';
import { readWolfChoices } from '@/lib/wolf/readWolfChoices';
import { setWolfChoice } from '@/lib/wolf/setWolfChoice';
import { subscribeWolfChoices } from '@/lib/wolf/subscribeWolfChoices';
import { drainQueue } from '@/lib/sync/syncWorker';
import { RAIL_HOLD_MS } from '@/lib/scorecard/scoreRail';
import { HoleClient, type HoleClientProps, ONBOARDING_KEY } from './HoleClient';
import {
  useGivenUpStrokeCount,
  useHoleCards,
  useLastDeliveredRefusal,
  useLocalEntered,
  useMyScoredHoles,
  usePendingSyncCount,
  useSiblingScoredHoles,
} from './holeLiveQueries';
import { useRefreshOnRise } from './useRefreshOnRise';
import { cardModeOf } from '@/lib/scoring/modes/types';
import type { StartType } from '@/lib/games/startType';

const writeScoreMock = writeScore as unknown as Mock;
const readWolfChoicesMock = readWolfChoices as unknown as Mock;
const setWolfChoiceMock = setWolfChoice as unknown as Mock;
const drainQueueMock = drainQueue as unknown as Mock;

function makePlayers(n = 4): HoleClientProps['players'] {
  return Array.from({ length: n }, (_, i) => ({
    userId: `u${i + 1}`,
    name: `Player ${i + 1}`,
    initial: `P`,
    extraStrokes: 0,
    initialStrokes: null,
    initialPutts: null,
    initialClientUpdatedAt: null,
    initialServerUpdatedAt: null,
    submitted: false,
  }));
}

/** A segment's full set of entered holes — «round complete» for that segment. */
const FRONT9_SCORED = Array.from({ length: 9 }, (_, i) => i + 1);
const BACK9_SCORED = Array.from({ length: 9 }, (_, i) => i + 10);

function baseProps(
  overrides: Partial<HoleClientProps> = {},
): HoleClientProps {
  return {
    gameId: 'g1',
    gameName: 'Sommerturnering',
    gameStatus: 'active',
    currentHole: 1,
    par: 4,
    strokeIndex: 7,
    myUserId: 'u1',
    myScoredHoles: [],
    players: makePlayers(),
    ...overrides,
  };
}

type LocalRow = { strokes?: number | null; putts?: number | null } | undefined;

/**
 * useHoleCards lays rows[i] on player i, as the Dexie read does. The holder is
 * read on every render, so a test can swap the rows between two renders — a
 * score arriving over realtime.
 */
function cardsFrom(holder: { rows: LocalRow[] }) {
  vi.mocked(useHoleCards).mockImplementation((_gameId, _hole, players) =>
    players.map((p, i) => ({
      ...p,
      score: holder.rows[i]?.strokes ?? null,
      putts: holder.rows[i]?.putts ?? null,
    })),
  );
}

function withLocalRows(rows: LocalRow[]) {
  cardsFrom({ rows });
}

function activeRowId(): string | null {
  const row = screen
    .getAllByTestId('flight-row')
    .find((r) => r.getAttribute('data-active') === 'true');
  return row?.getAttribute('data-player-id') ?? null;
}

function railButton(strokes: number): HTMLElement {
  const button = screen
    .getAllByTestId('rail-option')
    .find((b) => b.getAttribute('data-strokes') === String(strokes));
  if (!button) throw new Error(`no rail button for ${strokes}`);
  return button;
}

/** The second the rail stands still after a score from outside (fake timers). */
async function waitHold(ms = RAIL_HOLD_MS) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

async function tap(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element);
  });
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  // Defaults: no local scores, only the server's scored holes, no split-day
  // sibling, an empty sync queue.
  vi.mocked(useHoleCards).mockImplementation((_gameId, _hole, players) =>
    players.map((p) => ({ ...p, score: null, putts: null })),
  );
  vi.mocked(useMyScoredHoles).mockImplementation(
    (args) => new Set(args.myScoredHoles),
  );
  vi.mocked(useSiblingScoredHoles).mockReturnValue(null);
  vi.mocked(useLocalEntered).mockReturnValue([]);
  vi.mocked(usePendingSyncCount).mockReturnValue(0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('HoleClient — rendering', () => {
  it('renders one flight row per player (#2251)', () => {
    render(<HoleClient {...baseProps()} />);
    const rows = screen.getAllByTestId('flight-row');
    expect(rows.map((r) => r.getAttribute('data-player-id'))).toEqual([
      'u1',
      'u2',
      'u3',
      'u4',
    ]);
  });

  it('renders the tournament name in the header', () => {
    render(<HoleClient {...baseProps({ gameName: 'Tørny 2026' })} />);
    expect(screen.getByText('Tørny 2026')).toBeInTheDocument();
  });

  it('renders back link to the game home', () => {
    render(<HoleClient {...baseProps({ gameId: 'abc' })} />);
    const back = screen.getByRole('link', {
      name: 'Tilbake til turneringen',
    });
    expect(back.getAttribute('href')).toBe('/games/abc');
  });

});

/** The holes in the order they were entered, one minute apart. */
const inTurn = (holes: number[]) => holes.map((hole, i) => [hole, i * 60_000] as const);
const holesFrom = (start: number, count: number) => Array.from({ length: count }, (_, i) => ((start - 1 + i) % 18) + 1);

describe('HoleClient — bottom CTA', () => {
  it('shows "Tast inn scoren din" and is disabled when MY OWN score is missing (#1058)', () => {
    // No scores at all — including mine (u1, cards[0]).
    render(<HoleClient {...baseProps()} />);
    const btn = screen.getByRole('button', { name: 'Tast inn scoren din' });
    expect(btn.tagName).toBe('BUTTON');
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows "Neste hull · {N+1}" as soon as MY OWN score is entered, even if flight-mates are missing (#1058)', () => {
    withLocalRows([
      { strokes: 4 }, // u1 = myUserId — only mine is entered
      undefined,
      undefined,
      undefined,
    ]);
    render(<HoleClient {...baseProps({ currentHole: 7 })} />);
    const link = screen.getByRole('link', { name: 'Neste hull · 8' });
    expect(link.getAttribute('href')).toBe('/games/g1/holes/8');
  });

  it('shows "Lever scorekort" on hole 18 as soon as MY OWN score is entered (#1058)', () => {
    withLocalRows([
      { strokes: 4 }, // u1 = myUserId
      undefined,
      undefined,
      undefined,
    ]);
    render(<HoleClient {...baseProps({ currentHole: 18 })} />);
    const link = screen.getByRole('link', { name: 'Lever scorekort' });
    expect(link.getAttribute('href')).toBe('/games/g1/submit');
  });

  // #3174: a group that has begun 10–17 and none of 1–9 goes on to hole 1. The delivery is always on hole 18.
  it.each([
    ['has holes 10–17', [10, 11, 12, 13, 14, 15, 16, 17], ['Neste hull · 1', 'Lever scorekort']],
    ['started on hole 15', [15, 16, 17], ['Neste hull · 1', 'Lever scorekort']],
    ['has one hole of 1–9 too', [5, 10, 11, 12], ['Lever scorekort']],
    ['has holes 1–17', Array.from({ length: 17 }, (_, i) => i + 1), ['Lever scorekort']],
    ['has only hole 18', [], ['Lever scorekort']],
  ])('hole 18 when the group %s', (_what, groupHoles, links) => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    render(<HoleClient {...baseProps({ currentHole: 18, entered: inTurn(groupHoles) })} />);
    const onward = screen.getAllByRole('link', { name: /Neste hull|Lever scorekort/ });
    expect(onward.map((link) => link.textContent)).toEqual(links);
    expect(onward.at(-1)!.getAttribute('href')).toBe('/games/g1/submit');
    if (links.length === 2) expect(onward[0].getAttribute('href')).toBe('/games/g1/holes/1');
  });

  // #3174: the order is the group's own, as in the strip.
  it.each<[string, number[], StartType, number[], string[]]>([
    ['a shotgun from hole 5', holesFrom(5, 14), 'shotgun', [], ['Neste hull · 1', 'Lever scorekort']],
    ['a shotgun from hole 5 that is played', holesFrom(5, 18), 'shotgun', [], ['Lever scorekort']],
    ['a shotgun from hole 1', holesFrom(1, 18), 'shotgun', [], ['Lever scorekort']],
    ['a start on hole 10, back after hole 2', holesFrom(10, 11), 'first_tee', [], ['Neste hull · 1', 'Lever scorekort']],
    ['a start on hole 10 with hole 1 locked by a teammate', holesFrom(10, 9), 'first_tee', [1], ['Lever scorekort']],
    ['a start on hole 10 with only hole 8 empty, locked by a teammate', holesFrom(10, 18).filter((hole) => hole !== 8), 'first_tee', [7, 8, 9], ['Lever scorekort']],
  ])('hole 18 in %s', (_what, holes, startType, lockedHoles, links) => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    render(<HoleClient {...baseProps({ currentHole: 18, entered: inTurn(holes), startType, lockedHoles })} />);
    expect(screen.getAllByRole('link', { name: /Neste hull|Lever scorekort/ }).map((link) => link.textContent)).toEqual(links);
  });

  // #3174: a hole a teammate's delivery has locked is done for me, as on the round's page.
  it.each<[string, number[], string]>([
    ['locked by a teammate: the delivery', [14], 'Lever scorekort'],
    ['open: the next hole', [], 'Neste hull · 10'],
  ])('hole 9 after a start on hole 10, with hole 14 empty and %s', (_what, lockedHoles, label) => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    const holes = holesFrom(10, 18).filter((hole) => hole !== 14);
    render(<HoleClient {...baseProps({ currentHole: 9, entered: inTurn(holes), myScoredHoles: holes, lockedHoles })} />);
    expect(screen.getByRole('link', { name: /Neste hull|Lever scorekort/ }).textContent).toBe(label);
  });

  it('hole 18 with nothing entered in an ordinary round has no row for hole 1', () => {
    render(<HoleClient {...baseProps({ currentHole: 18 })} />);
    expect(screen.queryByText('Lever scorekort')).toBeNull();
  });

  // A row that comes with my number would push the number buttons up under the thumb.
  it.each<[string, number[], number[], StartType]>([
    ['after 10 and 11', [10, 11], [10, 11], 'first_tee'],
    ['in a shotgun that starts there', [], [18], 'shotgun'],
  ])('hole 18 before hole 1 keeps the place of the delivery from the start, out of reach until my number is in: %s', (_what, first, then, startType) => {
    const show = (mine: { strokes: number } | undefined) => {
      withLocalRows([mine, undefined, undefined, undefined]);
      const { unmount } = render(<HoleClient {...baseProps({ currentHole: 18, entered: inTurn(mine ? then : first), startType })} />);
      const row = screen.getByText('Lever scorekort').closest('a')!.parentElement!;
      const seen = { inReach: screen.queryByRole('link', { name: 'Lever scorekort' }) !== null, row: row.className, tag: row.outerHTML.replace(/ style="[^"]*"/, '') };
      unmount();
      return seen;
    };
    const before = show(undefined);
    const after = show({ strokes: 4 });
    expect([before.inReach, after.inReach]).toEqual([false, true]);
    expect(before.tag).toBe(after.tag);
  });

  it('still activates the CTA when literally everyone has entered a score', () => {
    withLocalRows([
      { strokes: 4 },
      { strokes: 5 },
      { strokes: 3 },
      { strokes: 4 },
    ]);
    render(<HoleClient {...baseProps({ currentHole: 7 })} />);
    const link = screen.getByRole('link', { name: 'Neste hull · 8' });
    expect(link.getAttribute('href')).toBe('/games/g1/holes/8');
  });
});

describe('HoleClient — missing flight-mate scores hint (#1058)', () => {
  // #2251: on the rail the rows show «—» for a missing score, so the hint
  // only lives on in Bingo Bango Bongo, which keeps its cards.
  it.each(['best_ball', 'singles_matchplay', 'skins', 'wolf'] as const)(
    'shows no hint in %s — the rows already show who is missing',
    (gameMode) => {
      withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
      render(<HoleClient {...baseProps({ gameMode })} />);
      expect(
        screen.queryByTestId('missing-flight-scores-hint'),
      ).not.toBeInTheDocument();
    },
  );

  it('BBB: shows a passive hint counting the other missing scores', () => {
    withLocalRows([
      { strokes: 4 }, // mine — entered
      undefined,
      undefined,
      { strokes: 5 },
    ]);
    render(<HoleClient {...baseProps({ gameMode: 'bingo_bango_bongo' })} />);
    const hint = screen.getByTestId('missing-flight-scores-hint');
    expect(hint.textContent).toContain('2');
  });

  it('BBB: my own missing score is not counted, and no hint when the rest are in', () => {
    // Nobody has entered anything: the hint counts the OTHER 3 cards only.
    const { unmount } = render(
      <HoleClient {...baseProps({ gameMode: 'bingo_bango_bongo' })} />,
    );
    expect(screen.getByTestId('missing-flight-scores-hint').textContent).toContain('3');
    unmount();

    withLocalRows([
      { strokes: 4 },
      { strokes: 5 },
      { strokes: 3 },
      { strokes: 4 },
    ]);
    render(<HoleClient {...baseProps({ gameMode: 'bingo_bango_bongo' })} />);
    expect(
      screen.queryByTestId('missing-flight-scores-hint'),
    ).not.toBeInTheDocument();
  });
});

describe('HoleClient — par-avvik-indikator (#240)', () => {
  it('viser ingen asterisk når parByGender ikke er satt', () => {
    render(<HoleClient {...baseProps()} />);
    expect(screen.queryByTestId('par-aside-marker')).not.toBeInTheDocument();
  });

  it('viser ingen asterisk når alle kjønn har samme par', () => {
    render(
      <HoleClient
        {...baseProps({
          par: 4,
          parByGender: { mens: 4, ladies: 4, juniors: 4 },
          playerGender: 'mens',
        })}
      />,
    );
    expect(screen.queryByTestId('par-aside-marker')).not.toBeInTheDocument();
  });

  it('viser asterisk når dame-par avviker, og tooltip ekskluderer egen kjønn', () => {
    render(
      <HoleClient
        {...baseProps({
          par: 4,
          parByGender: { mens: 4, ladies: 5, juniors: 4 },
          playerGender: 'mens',
        })}
      />,
    );
    const marker = screen.getByTestId('par-aside-marker');
    expect(marker).toBeInTheDocument();
    expect(marker.getAttribute('title')).toContain('Damer: 5');
    expect(marker.getAttribute('title')).toContain('Junior: 4');
    expect(marker.getAttribute('title')).not.toContain('Herrer');
  });

  it('viser asterisk når junior-par avviker for en damespiller', () => {
    render(
      <HoleClient
        {...baseProps({
          par: 5,
          parByGender: { mens: 4, ladies: 5, juniors: 4 },
          playerGender: 'ladies',
        })}
      />,
    );
    const marker = screen.getByTestId('par-aside-marker');
    expect(marker.getAttribute('title')).toContain('Herrer: 4');
    expect(marker.getAttribute('title')).toContain('Junior: 4');
    expect(marker.getAttribute('title')).not.toContain('Damer');
  });
});

describe('HoleClient — onboarding banner', () => {
  it('shows banner on hole 1 by default', () => {
    render(<HoleClient {...baseProps({ currentHole: 1 })} />);
    expect(screen.getByText(/Prøv dette/)).toBeInTheDocument();
  });

  it('hides banner on hole 2', () => {
    render(<HoleClient {...baseProps({ currentHole: 2 })} />);
    expect(screen.queryByText(/Prøv dette/)).not.toBeInTheDocument();
  });

  it('respects dismissed flag in localStorage', () => {
    localStorage.setItem(ONBOARDING_KEY, '1');
    render(<HoleClient {...baseProps({ currentHole: 1 })} />);
    expect(screen.queryByText(/Prøv dette/)).not.toBeInTheDocument();
  });
});

describe('HoleClient — score writes', () => {
  it('a rail tap writes par for the active seat, drains, and moves the rail on (#2251)', async () => {
    // #2211: u2 has submitted — their row is locked, so the rail skips it and
    // a tap on the row selects nothing.
    const players = makePlayers();
    players[1] = { ...players[1], submitted: true };
    cardsFrom({ rows: [undefined, undefined, undefined, undefined] });
    render(<HoleClient {...baseProps({ players })} />);
    expect(activeRowId()).toBe('u1');

    await tap(screen.getAllByTestId('flight-row')[1]);
    expect(activeRowId()).toBe('u1');

    await tap(railButton(4));
    expect(writeScoreMock).toHaveBeenCalledTimes(1);
    expect(writeScoreMock).toHaveBeenCalledWith({
      gameId: 'g1',
      userId: 'u1',
      holeNumber: 1,
      strokes: 4,
      enteredBy: 'u1',
    });
    expect(drainQueueMock).toHaveBeenCalled();
    expect(activeRowId()).toBe('u3');
  });
});

describe('HoleClient — stableford-modus', () => {
  // #2735 (the owner's answer): the hole page shows strokes only, so there is
  // no «Dine poeng: N» either, not even with my score entered on the hole.
  it('viser ingen poeng på hullsiden, heller ikke en poengsum', () => {
    withLocalRows([{ strokes: 4 }, { strokes: 5 }, undefined, undefined]);
    const { container } = render(<HoleClient {...baseProps({ gameMode: 'stableford' })} />);
    expect(container.textContent).not.toMatch(/poeng/i);
  });

  it('viser «Lever ditt scorekort» på siste hull for stableford', () => {
    withLocalRows([
      { strokes: 4 },
      { strokes: 5 },
      { strokes: 3 },
      { strokes: 4 },
    ]);
    render(
      <HoleClient
        {...baseProps({ currentHole: 18, gameMode: 'stableford' })}
      />,
    );
    const link = screen.getByRole('link', { name: 'Lever ditt scorekort' });
    expect(link.getAttribute('href')).toBe('/games/g1/submit');
  });

  it('viser «Lever scorekort» (uten «ditt») for best-ball', () => {
    withLocalRows([
      { strokes: 4 },
      { strokes: 5 },
      { strokes: 3 },
      { strokes: 4 },
    ]);
    render(
      <HoleClient
        {...baseProps({ currentHole: 18, gameMode: 'best_ball' })}
      />,
    );
    const link = screen.getByRole('link', { name: 'Lever scorekort' });
    expect(link.getAttribute('href')).toBe('/games/g1/submit');
  });
});

describe('HoleClient — modified stableford (#281)', () => {
  it('viser ikke lenger minus-poeng-banner på hull-skjermen', () => {
    render(<HoleClient {...baseProps({ gameMode: 'modified_stableford' })} />);
    expect(
      screen.queryByTestId('modified-stableford-banner'),
    ).not.toBeInTheDocument();
  });
});

describe('HoleClient — sync status line (#744)', () => {
  it('skjuler synkstatus-linjen på et tomt hull før første tastetrykk', () => {
    // On mount: syncing=false, savedAt='' — no real activity yet.
    // The SyncStatusLine must not appear to avoid a false "Lagret nylig" receipt.
    render(<HoleClient {...baseProps()} />);
    expect(screen.queryByTestId('sync-dot')).not.toBeInTheDocument();
  });

  it('shows the sync line while this round has strokes waiting', () => {
    // The UI side of #1370: HoleClient shows whatever usePendingSyncCount
    // gives. That the count leaves out other rounds' queue items is tested
    // in holeLiveQueries.test.ts.
    vi.mocked(usePendingSyncCount).mockReturnValue(1);
    render(<HoleClient {...baseProps({ gameId: 'g1' })} />);
    expect(vi.mocked(usePendingSyncCount)).toHaveBeenCalledWith('g1');
    expect(screen.getByTestId('sync-dot')).toBeInTheDocument();
  });
});

describe('HoleClient — own-card gate in team-collapsed modes (#1058)', () => {
  // Texas scramble: server collapses each team to ONE card, keyed on the
  // captain's userId. myUserId may not equal that captain's userId for
  // non-captain team members — "my card" must resolve via teamNumber, not
  // via cards[0].
  function makeTeamPlayers(): HoleClientProps['players'] {
    return [
      {
        userId: 'captain-team-1',
        name: 'Lag 1 · Ola, Kari',
        initial: '1',
        extraStrokes: 0,
        initialStrokes: null,
        initialPutts: null,
        initialClientUpdatedAt: null,
        initialServerUpdatedAt: null,
        submitted: false,
        teamNumber: 1,
      },
      {
        userId: 'captain-team-2',
        name: 'Lag 2 · Per, Anne',
        initial: '2',
        extraStrokes: 0,
        initialStrokes: null,
        initialPutts: null,
        initialClientUpdatedAt: null,
        initialServerUpdatedAt: null,
        submitted: false,
        teamNumber: 2,
      },
    ];
  }

  it('gates on MY team card (via teamNumber), not cards[0], for texas_scramble', () => {
    // I am a non-captain member of team 2 — my userId never appears as a
    // card userId, only teamNumber ties me to "Lag 2 · Per, Anne".
    withLocalRows([
      undefined, // team 1 card — not entered
      { strokes: 5 }, // team 2 card (mine) — entered
    ]);
    render(
      <HoleClient
        {...baseProps({
          gameMode: 'texas_scramble',
          players: makeTeamPlayers(),
          myUserId: 'im-not-the-captain',
          myTeamNumber: 2,
        })}
      />,
    );
    const link = screen.getByRole('link', { name: 'Neste hull · 2' });
    expect(link).toBeInTheDocument();
  });

  it('gates on MY team card for foursomes_matchplay (alternate-shot family)', () => {
    withLocalRows([
      undefined, // team 1 — not entered
      { strokes: 5 }, // team 2 (mine) — entered
    ]);
    render(
      <HoleClient
        {...baseProps({
          gameMode: 'foursomes_matchplay',
          players: makeTeamPlayers(),
          myUserId: 'im-not-the-captain',
          myTeamNumber: 2,
        })}
      />,
    );
    const link = screen.getByRole('link', { name: 'Neste hull · 2' });
    expect(link).toBeInTheDocument();
  });

  it('stays disabled when MY team card has no score yet, even if the other team is done', () => {
    withLocalRows([
      { strokes: 4 }, // team 1 — entered
      undefined, // team 2 (mine) — not entered
    ]);
    render(
      <HoleClient
        {...baseProps({
          gameMode: 'texas_scramble',
          players: makeTeamPlayers(),
          myUserId: 'im-not-the-captain',
          myTeamNumber: 2,
        })}
      />,
    );
    const btn = screen.getByRole('button', { name: 'Tast inn scoren din' });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  it('resolves my card by userId — not by team — in an individual format (#1657)', () => {
    // The other direction of the same rule: the collapse must stay OFF for an
    // individual format. I am the THIRD player, so a wrongly-collapsed lookup
    // falls through the teamNumber match to cards[0] — Player 1's empty card —
    // and the CTA would still read «Tast inn scoren din».
    withLocalRows([
      undefined, // u1 — not entered
      undefined, // u2 — not entered
      { strokes: 5 }, // u3 = myUserId — entered
      undefined, // u4 — not entered
    ]);
    render(
      <HoleClient
        {...baseProps({ gameMode: 'solo_strokeplay', myUserId: 'u3' })}
      />,
    );
    const link = screen.getByRole('link', { name: 'Neste hull · 2' });
    expect(link.getAttribute('href')).toBe('/games/g1/holes/2');
  });
});

describe('HoleClient — deliver CTA for a non-captain (#1577)', () => {
  // The team's rows live under the captain's user_id, so a non-captain has no
  // rows of their own. Which holes count as mine (the owner rule) is decided
  // in useMyScoredHoles and tested in holeLiveQueries.test.ts; here only the
  // UI reaction: a complete set surfaces the deliver CTA.
  const teamCard: HoleClientProps['players'] = [
    {
      userId: 'a-captain',
      name: 'Lag 1 · Ola, Kari',
      initial: '1',
      extraStrokes: 0,
      initialStrokes: null,
      initialPutts: null,
      initialClientUpdatedAt: null,
      initialServerUpdatedAt: null,
      submitted: false,
      teamNumber: 1,
    },
  ];
  const WHOLE_ROUND = new Set(Array.from({ length: 18 }, (_, i) => i + 1));

  it('texas_scramble: a complete TEAM card surfaces the deliver CTA for the non-captain', () => {
    withLocalRows([{ strokes: 4 }]);
    vi.mocked(useMyScoredHoles).mockReturnValue(WHOLE_ROUND);
    const holeStripSibling = {
      gameId: 'g-back9',
      holes: [10, 11, 12, 13, 14, 15, 16, 17, 18],
      gameMode: 'texas_scramble' as const,
      teamOwnerId: 'a-captain',
      formerTeamRowOwnerIds: [],
      scoredHoles: [],
      mySubmittedAt: null,
      status: 'active' as const,
    };
    render(
      <HoleClient
        {...baseProps({
          gameMode: 'texas_scramble',
          currentHole: 7,
          players: teamCard,
          myUserId: 'u-viewer',
          myTeamNumber: 1,
          myTeamScoreOwnerId: 'a-captain',
          myFormerTeamRowOwnerIds: ['u-withdrawn'],
          myScoredHoles: [1, 2],
          holeStripSibling,
        })}
      />,
    );
    const link = screen.getByRole('link', { name: 'Lever lagets scorekort' });
    expect(link.getAttribute('href')).toBe('/games/g1/submit');

    // The props reach the hooks — with them mocked by name, nothing else
    // checks that HoleClient hands them over.
    expect(vi.mocked(useMyScoredHoles)).toHaveBeenCalledWith(
      expect.objectContaining({
        gameId: 'g1',
        cardMode: 'texas_scramble',
        myUserId: 'u-viewer',
        myTeamScoreOwnerId: 'a-captain',
        myFormerTeamRowOwnerIds: ['u-withdrawn'],
        myScoredHoles: [1, 2],
      }),
    );
    expect(vi.mocked(useSiblingScoredHoles)).toHaveBeenCalledWith({
      holeStripSibling,
      myUserId: 'u-viewer',
    });
  });

  it('patsome: a complete round surfaces the deliver CTA for the non-captain', () => {
    withLocalRows([{ strokes: 4 }]);
    vi.mocked(useMyScoredHoles).mockReturnValue(WHOLE_ROUND);
    render(
      <HoleClient
        {...baseProps({
          gameMode: 'patsome',
          currentHole: 7,
          players: teamCard,
          myUserId: 'u-viewer',
          myTeamNumber: 1,
          myTeamScoreOwnerId: 'a-captain',
        })}
      />,
    );
    const link = screen.getByRole('link', { name: 'Lever scorekort' });
    expect(link.getAttribute('href')).toBe('/games/g1/submit');
  });

  // #3174: a teammate has delivered, which locks the strokes the team shares.
  // The player's own card is still open, and it is that card they deliver.
  describe('a teammate has delivered, and I have not', () => {
    const lockedCard = [{ ...teamCard[0], submitted: true }];
    const atHole = (currentHole: number, overrides: Partial<HoleClientProps> = {}) =>
      render(
        <HoleClient
          {...baseProps({
            gameMode: 'patsome',
            currentHole,
            players: lockedCard,
            myUserId: 'u-viewer',
            myTeamNumber: 1,
            myTeamScoreOwnerId: 'a-captain',
            ...overrides,
          })}
        />,
      );

    it('patsome, hole 12 without a score: on to the next hole, with the strokes locked', () => {
      atHole(12);
      expect(screen.getByRole('link', { name: /Neste hull/ }).getAttribute('href')).toBe('/games/g1/holes/13');
      expect(screen.getByTestId('flight-row')).toBeDisabled();
    });

    it('patsome, hole 18 without a score: deliver', () => {
      atHole(18);
      expect(screen.getByRole('link', { name: 'Lever scorekort' }).getAttribute('href')).toBe('/games/g1/submit');
      expect(screen.getByTestId('flight-row')).toBeDisabled();
    });

    it('a round card with team ball follows the same rule', () => {
      atHole(3, {
        gameMode: 'solo_strokeplay',
        cardMode: cardModeOf('solo_strokeplay', { team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }] }),
      });
      expect(screen.getByRole('link', { name: /Neste hull/ })).toBeInTheDocument();
    });

    it.each<[string, Partial<HoleClientProps>]>([
      ['the round is finished', { gameStatus: 'finished' }],
      ['texas_scramble, where one delivers for the team', { gameMode: 'texas_scramble' }],
    ])('stays closed when %s', (_name, overrides) => {
      atHole(18, overrides);
      expect(screen.queryByRole('link', { name: /Lever/ })).not.toBeInTheDocument();
    });
  });
});

describe('HoleClient — hole-segment scope (#1441)', () => {
  it('front9 game: hole 9 is the last hole, so the CTA offers "Lever scorekort" once my score is entered', () => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    render(
      <HoleClient {...baseProps({ currentHole: 9, holeRange: { from: 1, to: 9 } })} />,
    );
    const link = screen.getByRole('link', { name: 'Lever scorekort' });
    expect(link.getAttribute('href')).toBe('/games/g1/submit');
  });

  it('back9 game: hole 12 is NOT the last hole (18 is) — still shows "Neste hull"', () => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    render(
      <HoleClient {...baseProps({ currentHole: 12, holeRange: { from: 10, to: 18 } })} />,
    );
    const link = screen.getByRole('link', { name: 'Neste hull · 13' });
    expect(link.getAttribute('href')).toBe('/games/g1/holes/13');
  });

  it('back9 game: round is complete once 9 holes are filled (not 18) — CTA becomes submit even mid-round', () => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    render(
      <HoleClient
        {...baseProps({
          currentHole: 12,
          holeRange: { from: 10, to: 18 },
          myScoredHoles: BACK9_SCORED,
        })}
      />,
    );
    const link = screen.getByRole('link', { name: 'Lever scorekort' });
    expect(link.getAttribute('href')).toBe('/games/g1/submit');
  });

  it('front9 hole 9 with a resolved sibling: shows a secondary "Videre til hull 10" bridge link alongside the primary CTA (#1441 finding B)', () => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    render(
      <HoleClient
        {...baseProps({
          currentHole: 9,
          holeRange: { from: 1, to: 9 },
          segmentSibling: { gameId: 'back9-game', holeNumber: 10, gameMode: 'best_ball' },
        })}
      />,
    );
    // Primary CTA is untouched — still routes to this game's own submit flow.
    const submitLink = screen.getByRole('link', { name: 'Lever scorekort' });
    expect(submitLink.getAttribute('href')).toBe('/games/g1/submit');
    // Secondary bridge link navigates straight into the sibling's hole 10.
    const bridgeLink = screen.getByRole('link', {
      name: 'Videre til hull 10 · Best ball',
    });
    expect(bridgeLink.getAttribute('href')).toBe('/games/back9-game/holes/10');
  });

  it('front9 hole 9 with no sibling resolved: no bridge link renders', () => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    render(
      <HoleClient
        {...baseProps({ currentHole: 9, holeRange: { from: 1, to: 9 }, segmentSibling: null })}
      />,
    );
    expect(screen.queryByText(/Videre til hull/)).toBeNull();
  });
});

// #1466 §2: broModus — a front9 host whose back9 sibling is undelivered. The
// broBridge prop is the materialized broModus decision (server-resolved). When
// set it REPLACES every «Lever scorekort» with the bridge to hole 10 and
// suppresses the duplicate secondary link. Null → self-healed (deliver returns).
describe('HoleClient — broModus (#1466)', () => {
  const broBridge = { gameId: 'back9-game', holeNumber: 10, gameMode: 'best_ball' as const };

  it('broModus on hole 9: the bridge REPLACES the deliver-CTA and no duplicate secondary link renders', () => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    render(
      <HoleClient
        {...baseProps({
          currentHole: 9,
          holeRange: { from: 1, to: 9 },
          // Boundary hole → both broBridge (primary) and segmentSibling
          // (secondary) would be set; secondary must be suppressed.
          segmentSibling: { gameId: 'back9-game', holeNumber: 10, gameMode: 'best_ball' },
          broBridge,
        })}
      />,
    );
    // No «Lever scorekort» anywhere — one delivery happens on the back9 host.
    expect(screen.queryByRole('link', { name: 'Lever scorekort' })).toBeNull();
    // Exactly ONE bridge link (the primary CTA), routing into the sibling.
    const bridges = screen.getAllByRole('link', {
      name: 'Videre til hull 10 · Best ball',
    });
    expect(bridges).toHaveLength(1);
    expect(bridges[0].getAttribute('href')).toBe('/games/back9-game/holes/10');
  });

  it('broModus on a mid-round front9 hole once complete: the bridge replaces the deliver-CTA there too (not just hole 9)', () => {
    render(
      <HoleClient
        {...baseProps({
          currentHole: 3,
          holeRange: { from: 1, to: 9 },
          myScoredHoles: FRONT9_SCORED, // roundComplete surfaces the CTA on every hole
          broBridge,
        })}
      />,
    );
    expect(screen.queryByRole('link', { name: 'Lever scorekort' })).toBeNull();
    const bridge = screen.getByRole('link', {
      name: 'Videre til hull 10 · Best ball',
    });
    expect(bridge.getAttribute('href')).toBe('/games/back9-game/holes/10');
  });

  it('self-healing: broBridge null (sibling delivered) → the deliver-CTA returns on the front9 host', () => {
    render(
      <HoleClient
        {...baseProps({
          currentHole: 3,
          holeRange: { from: 1, to: 9 },
          myScoredHoles: FRONT9_SCORED,
          // broBridge is null because the back9 was delivered (e.g. front9
          // rejected after the cascade) — the server passes no boundary bridge
          // off hole 9 anyway.
          segmentSibling: null,
          broBridge: null,
        })}
      />,
    );
    const submitLink = screen.getByRole('link', { name: 'Lever scorekort' });
    expect(submitLink.getAttribute('href')).toBe('/games/g1/submit');
  });
});

// #2251: the score rail. One test per row of the contract's edge-case table
// that isn't pure logic (those live in lib/scorecard/scoreRail.test.ts).
describe('HoleClient — score rail (#2251)', () => {
  const empty = (): LocalRow[] => [undefined, undefined, undefined, undefined];

  it('starts on my seat, walks 2 → 3 → 4 → 1, then shrinks to one line', async () => {
    cardsFrom({ rows: empty() });
    render(<HoleClient {...baseProps({ myUserId: 'u2' })} />);
    const seen: Array<string | null> = [activeRowId()];
    for (let i = 0; i < 4; i++) {
      await tap(railButton(4));
      seen.push(screen.queryByTestId('score-rail-all-scored') ? null : activeRowId());
    }
    expect(seen).toEqual(['u2', 'u3', 'u4', 'u1', null]);
    expect(screen.queryAllByTestId('rail-option')).toHaveLength(0);
  });

  it('«Neste: X →» skips a player without writing', async () => {
    cardsFrom({ rows: empty() });
    render(<HoleClient {...baseProps()} />);
    await tap(screen.getByTestId('score-rail-skip'));
    expect(activeRowId()).toBe('u2');
    expect(writeScoreMock).not.toHaveBeenCalled();
  });

  // The others' rows stay open on purpose: whoever keeps score for the group may
  // go on after withdrawing, and the server takes the strokes
  // (`can_enter_strokes_for`, 0286). Only my own card is locked.
  it('when I have withdrawn, the rail starts on the first empty seat that is not mine', () => {
    cardsFrom({ rows: empty() });
    render(<HoleClient {...baseProps({ withdrawn: true })} />);
    expect(activeRowId()).toBe('u2');
    expect((screen.getAllByTestId('flight-row')[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it('when everyone has a score on load: one line, and «Neste hull» is live', () => {
    withLocalRows([{ strokes: 4 }, { strokes: 5 }, { strokes: 3 }, { strokes: 4 }]);
    render(<HoleClient {...baseProps({ currentHole: 7 })} />);
    expect(screen.getByTestId('score-rail-all-scored')).toBeInTheDocument();
    expect(activeRowId()).toBeNull();
    expect(screen.getByRole('link', { name: 'Neste hull · 8' })).toBeInTheDocument();
  });

  it('putts are hidden (#3042): a stored «on» shows no pill and no chips, and the rail moves on', async () => {
    localStorage.setItem('torny:putts:g1', '1');
    cardsFrom({ rows: empty() });
    render(<HoleClient {...baseProps({ gameMode: 'stableford' })} />);
    expect(screen.queryByRole('switch', { name: 'Registrer putter' })).toBeNull();
    expect(screen.queryByTestId('rail-putts')).toBeNull();

    await tap(railButton(4));
    expect(screen.queryByTestId('putts-chips')).toBeNull();
    expect(activeRowId()).toBe('u2');
  });

  it('a realtime score moves the rail on from a seat it chose, but not from a row the user picked', async () => {
    vi.useFakeTimers();
    const holder = { rows: empty() };
    cardsFrom(holder);
    const props = baseProps();
    const { rerender } = render(<HoleClient {...props} />);
    expect(activeRowId()).toBe('u1');

    // A flight-mate's phone enters u1 — the rail chose u1 itself, so it moves,
    // after the second it stands still.
    holder.rows = [{ strokes: 5 }, undefined, undefined, undefined];
    rerender(<HoleClient {...props} />);
    await waitHold();
    expect(activeRowId()).toBe('u2');

    // I pick u3's row; a score for u3 arrives — the rail stays on my choice.
    await tap(screen.getAllByTestId('flight-row')[2]);
    holder.rows = [{ strokes: 5 }, undefined, { strokes: 6 }, undefined];
    rerender(<HoleClient {...props} />);
    expect(activeRowId()).toBe('u3');
  });

  it('correcting a row: −/+ and «Angre» write, and the rail stays on it', async () => {
    cardsFrom({ rows: [{ strokes: 5 }, undefined, undefined, undefined] });
    render(<HoleClient {...baseProps()} />);
    expect(activeRowId()).toBe('u2');

    await tap(screen.getAllByTestId('flight-row')[0]);
    expect(activeRowId()).toBe('u1');
    await tap(screen.getByRole('button', { name: '-1 for Player 1' }));
    expect(writeScoreMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'u1', strokesFrom: expect.any(Function) }),
    );
    expect(writeScoreMock.mock.lastCall![0].strokesFrom(5)).toBe(4);
    await tap(screen.getByRole('button', { name: 'Nullstill scoren for Player 1' }));
    expect(writeScoreMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'u1', strokes: null }),
    );
    expect(activeRowId()).toBe('u1');
  });

  it('«Annet» opens the sheet for the active player, and a pick moves the rail on', async () => {
    cardsFrom({ rows: empty() });
    render(<HoleClient {...baseProps()} />);
    await tap(screen.getByTestId('rail-other'));
    await tap(screen.getByRole('button', { name: 'Sett score til 9' }));
    expect(writeScoreMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'u1', strokes: 9 }),
    );
    expect(activeRowId()).toBe('u2');
  });

  it('a plus handicap shows the stroke it gives away, and the buttons say only the term against par (#2635)', () => {
    const players = makePlayers();
    players[0] = { ...players[0], extraStrokes: -1 };
    cardsFrom({ rows: empty() });
    render(<HoleClient {...baseProps({ players })} />);
    expect(screen.getByTestId('score-rail-heading').textContent).toBe('Player 1');
    expect(screen.getByTestId('score-rail-strokes').textContent).toBe('Mister 1 slaggir bort 1 slag på hullet');
    expect(railButton(4).getAttribute('aria-label')).toBe('Sett 4 slag for Player 1: Par');
    expect(railButton(4).textContent).toBe('4Par');
  });

  // #2735 (the owner's answer, reverses #2635): while strokes are entered the
  // page shows only gross, in the stableford family too. No points on the
  // buttons, the rows or «Stryk».
  it.each(['stableford', 'modified_stableford'] as const)(
    '%s: no points on the buttons, the rows or «Stryk»',
    async (gameMode) => {
      const players = makePlayers();
      players[0] = { ...players[0], extraStrokes: 1 };
      cardsFrom({ rows: [undefined, { strokes: 4 }, undefined, undefined] });
      render(<HoleClient {...baseProps({ gameMode, players })} />);
      expect(screen.getByTestId('score-rail-strokes').textContent).toContain('Får 1 slag');
      expect(railButton(4).getAttribute('aria-label')).toBe('Sett 4 slag for Player 1: Par');
      expect(railButton(4).textContent).toBe('4Par');
      for (const option of screen.getAllByTestId('rail-option')) {
        expect(option.getAttribute('aria-label')).not.toMatch(/poeng|netto/);
        expect(option.textContent).not.toMatch(/\d p$/);
      }
      for (const row of screen.getAllByTestId('flight-row')) {
        expect(row.textContent).not.toMatch(/\d p|poeng/);
      }
      await tap(screen.getByTestId('rail-other'));
      expect(screen.getByTestId('specific-value-strike').textContent).toBe('Stryk');
    },
  );

  const teamPlayers = (): HoleClientProps['players'] =>
    [1, 2].map((team) => ({
      userId: `captain-team-${team}`,
      name: `Lag ${team}`,
      initial: String(team),
      extraStrokes: 0,
      initialStrokes: null,
      initialPutts: null,
      initialClientUpdatedAt: null,
      initialServerUpdatedAt: null,
      submitted: false,
      teamNumber: team,
    }));

  it.each([
    { gameMode: 'texas_scramble' as const, currentHole: 1 },
    { gameMode: 'foursomes_matchplay' as const, currentHole: 1 },
    { gameMode: 'patsome' as const, currentHole: 7 },
  ])('$gameMode on hole $currentHole: one row per team, starting on my team', ({ gameMode, currentHole }) => {
    cardsFrom({ rows: [undefined, undefined] });
    render(
      <HoleClient
        {...baseProps({
          gameMode,
          currentHole,
          players: teamPlayers(),
          myUserId: 'im-not-the-captain',
          myTeamNumber: 2,
        })}
      />,
    );
    expect(screen.getAllByTestId('flight-row')).toHaveLength(2);
    expect(activeRowId()).toBe('captain-team-2');
  });

  it('patsome on holes 1–6 keeps one row per player', () => {
    cardsFrom({ rows: empty() });
    render(<HoleClient {...baseProps({ gameMode: 'patsome', currentHole: 3 })} />);
    expect(screen.getAllByTestId('flight-row')).toHaveLength(4);
  });

  it('Bingo Bango Bongo keeps its cards and has no rail', () => {
    render(<HoleClient {...baseProps({ gameMode: 'bingo_bango_bongo' })} />);
    expect(screen.getAllByTestId('score-card')).toHaveLength(4);
    expect(screen.queryByTestId('score-rail')).not.toBeInTheDocument();
    expect(screen.queryAllByTestId('flight-row')).toHaveLength(0);
  });

  it('a locked page hides the rail and leaves the rows read-only', () => {
    render(<HoleClient {...baseProps({ gameStatus: 'finished' })} />);
    expect(screen.queryByTestId('score-rail')).not.toBeInTheDocument();
    for (const row of screen.getAllByTestId('flight-row')) {
      expect((row as HTMLButtonElement).disabled).toBe(true);
    }
  });
});

// The active player's own phone sends his score while I am on my way down to the
// button. The rail stands on him for a second, so the tap goes to the one I saw.
describe('HoleClient — a tap never lands on another player', () => {
  const empty = (): LocalRow[] => [undefined, undefined, undefined, undefined];
  const olaIn = (): LocalRow[] => [{ strokes: 5 }, undefined, undefined, undefined];

  function open() {
    vi.useFakeTimers();
    const holder = { rows: empty() };
    cardsFrom(holder);
    const props = baseProps();
    const { rerender } = render(<HoleClient {...props} />);
    expect(activeRowId()).toBe('u1');
    return { holder, props, rerender };
  }

  it('a tap right after the score arrived goes to the same player', async () => {
    const { holder, props, rerender } = open();
    holder.rows = olaIn();
    rerender(<HoleClient {...props} />);
    expect(activeRowId()).toBe('u1');
    // No «−», «+» or «Angre» yet: they would push the buttons under the thumb.
    expect(screen.queryByTestId('rail-undo')).toBeNull();

    await tap(railButton(5));
    expect(writeScoreMock.mock.calls.map(([a]) => [a.userId, a.strokes])).toEqual([['u1', 5]]);
    // My own tap moves the rail at once.
    expect(activeRowId()).toBe('u2');
  });

  it('moves on after one second, counted from the first change', async () => {
    const { holder, props, rerender } = open();
    holder.rows = olaIn();
    rerender(<HoleClient {...props} />);
    await waitHold(RAIL_HOLD_MS - 1);
    holder.rows = [{ strokes: 5 }, undefined, { strokes: 6 }, undefined];
    rerender(<HoleClient {...props} />);
    expect(activeRowId()).toBe('u1');
    await waitHold(1);
    expect(activeRowId()).toBe('u2');
  });

  it('keeps «Neste» as it was meanwhile, also when that player gets a score', async () => {
    const { holder, props, rerender } = open();
    const next = screen.getByTestId('score-rail-skip').textContent;
    holder.rows = [{ strokes: 5 }, { strokes: 6 }, undefined, undefined];
    rerender(<HoleClient {...props} />);
    expect(screen.getByTestId('score-rail-skip').textContent).toBe(next);
    await waitHold();
    expect(activeRowId()).toBe('u3');
    expect(screen.getByTestId('score-rail-skip').textContent).not.toBe(next);
  });

  it('waits with «− + Angre» when the row I chose gets its score', async () => {
    const { holder, props, rerender } = open();
    await tap(screen.getAllByTestId('flight-row')[1]);
    holder.rows = [undefined, { strokes: 6 }, undefined, undefined];
    rerender(<HoleClient {...props} />);
    expect(activeRowId()).toBe('u2');
    expect(screen.queryByTestId('rail-undo')).toBeNull();
    await waitHold();
    expect(activeRowId()).toBe('u2');
    expect(screen.getByTestId('rail-undo')).toBeInTheDocument();
  });

  it('waits with «Neste» when the only other player gets a score', async () => {
    const { holder, props, rerender } = open();
    holder.rows = [undefined, { strokes: 6 }, { strokes: 6 }, undefined];
    rerender(<HoleClient {...props} />);
    await waitHold();
    const next = screen.getByTestId('score-rail-skip').textContent;
    holder.rows = [undefined, { strokes: 6 }, { strokes: 6 }, { strokes: 4 }];
    rerender(<HoleClient {...props} />);
    expect(screen.getByTestId('score-rail-skip').textContent).toBe(next);
    await waitHold();
    expect(activeRowId()).toBe('u1');
    expect(screen.queryByTestId('score-rail-skip')).toBeNull();
  });

  it('a tap on «Neste» meanwhile goes to the player it named, though they have a score by now', async () => {
    const { holder, props, rerender } = open();
    holder.rows = [undefined, { strokes: 6 }, undefined, undefined];
    rerender(<HoleClient {...props} />);
    await tap(screen.getByTestId('score-rail-skip'));
    expect(activeRowId()).toBe('u2');
    expect(screen.getByTestId('rail-undo')).toBeInTheDocument();
  });

  it('gives the active player their own full second when «Neste» changed first', async () => {
    const { holder, props, rerender } = open();
    holder.rows = [undefined, { strokes: 6 }, undefined, undefined];
    rerender(<HoleClient {...props} />);
    await waitHold(RAIL_HOLD_MS - 100);
    holder.rows = [{ strokes: 5 }, { strokes: 6 }, undefined, undefined];
    rerender(<HoleClient {...props} />);
    await waitHold(RAIL_HOLD_MS - 1);
    expect(activeRowId()).toBe('u1');
    await waitHold(1);
    expect(activeRowId()).toBe('u3');
  });

  it('writes nothing when the active card is locked in the same moment', async () => {
    const { holder, props, rerender } = open();
    holder.rows = olaIn();
    const players = makePlayers();
    players[0] = { ...players[0], submitted: true };
    // I am u2 here, so the page itself stays open.
    rerender(<HoleClient {...props} myUserId="u2" players={players} />);
    await tap(railButton(5));
    expect(writeScoreMock).not.toHaveBeenCalled();
    await waitHold();
    expect(activeRowId()).toBe('u2');
  });

  it('two quick taps on «+» give two strokes', async () => {
    withLocalRows([{ strokes: 5 }, undefined, undefined, undefined]);
    render(<HoleClient {...baseProps()} />);
    await tap(screen.getAllByTestId('flight-row')[0]);
    const plus = screen.getByTestId('rail-step-up');
    await act(async () => {
      fireEvent.click(plus);
      fireEvent.click(plus);
    });
    // Each tap works from what is stored when it is written.
    const stored = writeScoreMock.mock.calls.reduce(
      (n, [a]) => (a.strokesFrom ? a.strokesFrom(n) : a.strokes),
      5,
    );
    expect(stored).toBe(7);
  });

  it('a save that fails says so, and the rail stays on the player', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    withLocalRows(empty());
    render(<HoleClient {...baseProps()} />);
    writeScoreMock.mockRejectedValueOnce(new Error('QuotaExceededError'));
    await tap(railButton(5));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Fikk ikke lagret scoren. Trykk på tallet én gang til.',
    );
    expect(activeRowId()).toBe('u1');
    expect(drainQueueMock).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();

    // The next tap is stored: the line goes away and the rail moves on.
    await tap(railButton(5));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(activeRowId()).toBe('u2');
  });

  it('«Angre» that fails says so too', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    withLocalRows(olaIn());
    render(<HoleClient {...baseProps()} />);
    await tap(screen.getAllByTestId('flight-row')[0]);
    writeScoreMock.mockRejectedValueOnce(new Error('QuotaExceededError'));
    await tap(screen.getByTestId('rail-undo'));
    expect(screen.getByRole('alert')).toHaveTextContent('Fikk ikke fjernet scoren. Prøv én gang til.');
    logged.mockRestore();
  });
});

describe('HoleClient — «Hvem sitt utslag» (#2580)', () => {
  // The picker's own behaviour (locks, withdrawn viewer, writes) is in
  // TeeShotPicker.test.tsx; here only that the hole page mounts it.
  const teeShots: HoleClientProps['teeShots'] = {
    minimum: 4,
    teams: [
      {
        teamNumber: 1,
        members: ['u1', 'u2', 'u3', 'u4'].map((userId) => ({
          userId,
          name: userId,
          submittedAt: null,
          withdrawnAt: null,
        })),
      },
    ],
  };

  it('a game with the setting gets the picker under the flight', () => {
    render(<HoleClient {...baseProps({ gameMode: 'shamble', teeShots })} />);
    expect(screen.getByTestId('tee-shot-picker')).toBeInTheDocument();
    expect(screen.getByTestId('tee-shot-u2')).toBeEnabled();
  });

  it('a game without it has no picker', () => {
    render(<HoleClient {...baseProps({ gameMode: 'shamble' })} />);
    expect(screen.queryByTestId('tee-shot-picker')).toBeNull();
  });
});

// #2314 — the hole page takes the wolf from the engine's hole row, and the
// flow and the catch-up line reach the wolf's dialog and the rest of the flight.
describe('HoleClient — wolf on the hole (#2314)', () => {
  const wolfPlayers = [1, 2, 3, 4].map((n) => ({
    userId: `u${n}`,
    teamNumber: n,
    name: `Player ${n}`,
  }));
  const pointsBefore = { u1: 9, u2: 6, u3: 4, u4: 6 };

  function wolfProps(overrides: Partial<HoleClientProps> = {}) {
    return baseProps({
      gameMode: 'wolf',
      currentHole: 17,
      wolfPlayers,
      wolfChoices: [],
      wolfPointsByUser: pointsBefore,
      wolfStake: 1,
      wolfRule: 'catch_up',
      ...overrides,
    });
  }

  it("the engine's wolf gets the dialog with the steps, the tag and the gap", () => {
    render(
      <HoleClient {...wolfProps({ myUserId: 'u3', wolfTurn: { userId: 'u3', catchUp: true } })} />,
    );
    expect(screen.getByTestId('wolf-choice-modal')).toBeInTheDocument();
    expect(screen.getByTestId('wolf-flow-steps').querySelectorAll('li')).toHaveLength(4);
    expect(screen.getAllByTestId('wolf-catch-up').length).toBeGreaterThan(0);
    expect(screen.getByTestId('wolf-catch-up-line').textContent).toBe(
      'Du ligger 5 poeng bak lederen, så du er ulv på dette hullet.',
    );
  });

  it('the others see who is wolf, the flow and the gap in the context line', () => {
    render(
      <HoleClient {...wolfProps({ myUserId: 'u1', wolfTurn: { userId: 'u3', catchUp: true } })} />,
    );
    expect(screen.queryByTestId('wolf-choice-modal')).not.toBeInTheDocument();
    const line = screen.getByTestId('wolf-badge').textContent ?? '';
    expect(line).toContain('Wolf: Player 3 — venter på valg');
    expect(line).toContain('Player 3 ligger 5 poeng bak lederen og er ulv på dette hullet.');
    expect(line).toContain('Player 3 slår sist og sier ja eller nei rett etter hvert utslag.');
  });

  it('a running reveal game shows the tag alone, with no gap', () => {
    render(
      <HoleClient
        {...wolfProps({
          myUserId: 'u3',
          hideNetto: true,
          wolfStake: undefined,
          wolfTurn: { userId: 'u3', catchUp: true },
        })}
      />,
    );
    expect(screen.getAllByTestId('wolf-catch-up').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('wolf-catch-up-line')).not.toBeInTheDocument();
  });

  const blind = { holeNumber: 17, wolfUserId: 'u3', choice: 'blind' as const, partnerUserId: null };
  const turn = { userId: 'u3', catchUp: false };

  it('the wolf can change a saved Blind Wolf: the badge has the way in, and the new choice shows at once', async () => {
    readWolfChoicesMock.mockResolvedValue([blind]);
    render(<HoleClient {...wolfProps({ myUserId: 'u3', wolfTurn: turn, wolfChoices: [blind] })} />);
    expect(screen.queryByTestId('wolf-choice-modal')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Endre valget' }));
    expect(screen.getByTestId('wolf-blind-button')).toHaveTextContent('Valgt nå');

    readWolfChoicesMock.mockResolvedValue([{ ...blind, choice: 'lone' }]);
    fireEvent.click(screen.getByTestId('wolf-lone-button'));
    await waitFor(() => expect(screen.queryByTestId('wolf-choice-modal')).toBeNull());
    expect(setWolfChoiceMock).toHaveBeenCalledWith(
      expect.objectContaining({ holeNumber: 17, wolfUserId: 'u3', choice: 'lone', partnerUserId: null }),
    );
    expect(screen.getByTestId('wolf-badge')).toHaveTextContent('Lone Wolf');
  });

  // Next keeps the last pages hidden instead of unmounting them, so the hole's
  // state outlives a change of hole.
  it('the wolf who closed the window without a choice gets it again when they come back to the hole', () => {
    const hole = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <HoleClient {...wolfProps({ myUserId: 'u3', wolfTurn: turn })} />
      </Activity>
    );
    const { rerender } = render(hole('visible'));
    fireEvent.click(screen.getByTestId('wolf-modal-close'));
    expect(screen.queryByTestId('wolf-choice-modal')).toBeNull();
    rerender(hole('hidden'));
    rerender(hole('visible'));
    expect(screen.getByTestId('wolf-choice-modal')).toBeVisible();
  });

  it('a change that was open when the hole was left is closed when the wolf comes back', () => {
    readWolfChoicesMock.mockResolvedValue([blind]);
    const hole = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <HoleClient {...wolfProps({ myUserId: 'u3', wolfTurn: turn, wolfChoices: [blind] })} />
      </Activity>
    );
    const { rerender } = render(hole('visible'));
    fireEvent.click(screen.getByRole('button', { name: 'Endre valget' }));
    rerender(hole('hidden'));
    rerender(hole('visible'));
    expect(screen.queryByTestId('wolf-choice-modal')).toBeNull();
  });

  it('a change that fails after the wolf has left the hole is told on the hole when they come back', async () => {
    clearUnsavedChoices();
    readWolfChoicesMock.mockResolvedValue([blind]);
    let answer!: (a: unknown) => void;
    setWolfChoiceMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const hole = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <HoleClient {...wolfProps({ myUserId: 'u3', wolfTurn: turn, wolfChoices: [blind] })} />
      </Activity>
    );
    const { rerender } = render(hole('visible'));
    fireEvent.click(screen.getByRole('button', { name: 'Endre valget' }));
    fireEvent.click(screen.getByTestId('wolf-lone-button'));
    rerender(hole('hidden'));
    await act(async () => answer({ ok: false, error: 'save_failed' }));
    rerender(hole('visible'));

    const badge = screen.getByTestId('wolf-badge');
    expect(badge).toHaveTextContent('Blind Wolf');
    expect(within(badge).getByRole('alert')).toHaveTextContent('Ikke lagret');
    // The window tells it itself, and settling for the saved choice takes it away.
    fireEvent.click(screen.getByRole('button', { name: 'Endre valget' }));
    expect(within(badge).queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('wolf-modal-error')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('wolf-modal-close'));
    expect(within(screen.getByTestId('wolf-badge')).queryByRole('alert')).toBeNull();
  });

  it('only the wolf on the hole gets «Endre valget», and only while the round runs', () => {
    const { unmount } = render(<HoleClient {...wolfProps({ myUserId: 'u1', wolfTurn: turn, wolfChoices: [blind] })} />);
    expect(screen.getByTestId('wolf-badge')).toHaveTextContent('Blind Wolf');
    expect(screen.queryByRole('button', { name: 'Endre valget' })).toBeNull();
    unmount();
    render(<HoleClient {...wolfProps({ myUserId: 'u3', wolfTurn: turn, wolfChoices: [blind], gameStatus: 'finished' })} />);
    expect(screen.queryByRole('button', { name: 'Endre valget' })).toBeNull();
  });

  it('the other phones get a changed choice the way they got the first: the change signal, then a read', async () => {
    readWolfChoicesMock.mockResolvedValue([blind]);
    render(<HoleClient {...wolfProps({ myUserId: 'u1', wolfTurn: turn, wolfChoices: [blind] })} />);
    const signal = vi.mocked(subscribeWolfChoices).mock.lastCall![1];
    readWolfChoicesMock.mockResolvedValue([{ ...blind, choice: 'partner', partnerUserId: 'u2' }]);
    act(() => signal({ ...blind, choice: 'partner', partnerUserId: 'u2' }));
    await waitFor(() => expect(screen.getByTestId('wolf-badge')).toHaveTextContent('partner: Player 2'));
  });

  it('without the engine, the rule picks the wolf as a fallback', () => {
    // 9 · 6 · 4 · 6 before hole 17: u3 is 5 behind (≥ 4) and is the wolf.
    render(<HoleClient {...wolfProps({ myUserId: 'u3', wolfTurn: undefined })} />);
    expect(screen.getByTestId('wolf-choice-modal')).toBeInTheDocument();
  });
});

describe('HoleClient — side contest rows (#2283)', () => {
  const ctp = { category: 'closest_to_pin', source: 'game' } as const;
  const sideContest = (overrides: Partial<NonNullable<HoleClientProps['sideContest']>> = {}) => ({
    contests: [ctp],
    canReport: true,
    claims: { failed: false, side: [], gir: undefined },
    players: makePlayers().map((p) => ({
      userId: p.userId,
      name: p.name,
      shortName: p.name,
      initial: 'P',
      teamNumber: null,
      withdrawn: false,
    })),
    names: Object.fromEntries(makePlayers().map((p) => [p.userId, p.name])),
    ...overrides,
  });

  it('the row is the first thing in the content, above the flight list (H2)', () => {
    render(<HoleClient {...baseProps({ currentHole: 7, sideContest: sideContest() })} />);
    const row = screen.getByTestId('side-contest-closest_to_pin');
    const content = screen.getByTestId('side-contests').parentElement as HTMLElement;
    // The wrapper is the first child of the content div, and the flight list comes after it.
    expect(content.firstElementChild).toBe(screen.getByTestId('side-contests'));
    expect(content).toContainElement(screen.getByTestId('flight-list'));
    expect(
      screen.getByTestId('side-contests').compareDocumentPosition(screen.getByTestId('flight-list')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(row).toHaveTextContent('Nærmest pinnen');
    expect(row).toHaveTextContent('Meld inn');
  });

  it('shows no row when the player cannot report (withdrawn, no flight, or the round is over)', () => {
    render(<HoleClient {...baseProps({ sideContest: sideContest({ canReport: false, claims: null, players: [], names: {} }) })} />);
    expect(screen.queryByTestId('side-contests')).toBeNull();
  });

  it('shows no row on a hole without a side contest, and none when the prop is left out', () => {
    const { unmount } = render(<HoleClient {...baseProps({ sideContest: null })} />);
    expect(screen.queryByTestId('side-contests')).toBeNull();
    unmount();
    render(<HoleClient {...baseProps()} />);
    expect(screen.queryByTestId('side-contests')).toBeNull();
  });

  it('with several contests the rows stand together above the flight', () => {
    render(
      <HoleClient
        {...baseProps({
          sideContest: sideContest({
            contests: [ctp, { category: 'longest_drive', source: 'game' }],
            claims: { failed: false, side: [], gir: undefined },
          }),
        })}
      />,
    );
    const wrapper = screen.getByTestId('side-contests');
    expect(Array.from(wrapper.children).map((c) => c.getAttribute('data-testid'))).toEqual([
      'side-contest-closest_to_pin',
      'side-contest-longest_drive',
    ]);
  });
});

// #3174: the server rendered which cards are in. A stroke refused because the
// team has delivered means the page is behind, and its buttons still look open.
it('reads the page again when the queue replaced a stroke because the team delivered', () => {
  const notice = vi.mocked(useLastDeliveredRefusal).mockReturnValue('2026-12-25T10:00:00.000Z');
  render(<HoleClient {...baseProps()} />);
  expect(useRefreshOnRise).toHaveBeenCalledWith('2026-12-25T10:00:00.000Z');
  notice.mockReturnValue('');
});

describe('HoleClient — a minicup (#3199)', () => {
  const ids = ['u1', 'u2', 'u3', 'u4'];
  const miniCup = (last: number): HoleClientProps['miniCup'] => ({
    setup: 'known',
    config: stampNewGameModeConfig(buildMiniCupConfig()),
    // u2 gets a stroke on hole 1–5 in the semifinal against u1.
    players: ids.map((userId, i) => ({
      userId,
      teamNumber: i + 1,
      flightNumber: 1,
      courseHandicap: userId === 'u2' ? 15 : 10,
    })),
    holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
    strokes: ids.flatMap((userId) =>
      Array.from({ length: last }, (_, i) => ({ userId, holeNumber: i + 1, strokes: 4, clientUpdatedAt: null })),
    ),
    names: { u1: 'Selma', u2: 'Aksel', u3: 'Tuva', u4: 'Even' },
  });

  it('says who you meet under the hole number, and in every row', () => {
    render(<HoleClient {...baseProps({ gameMode: 'mini_cup', currentHole: 2, miniCup: miniCup(1) })} />);
    expect(screen.getByTestId('mini-cup-line')).toHaveTextContent('Semifinale mot Aksel');
    expect(screen.getByTestId('mini-cup-line-side')).toHaveTextContent('Hull 10: finaler');
    const rows = screen.getAllByTestId('flight-row');
    expect(rows.map((r) => r.querySelector('[data-testid="flight-row-match"]')?.textContent)).toEqual([
      'Møter Aksel',
      'Møter deg · får 1 slag',
      'Møter Even',
      'Møter Tuva',
    ]);
    // Read out with a comma: a screen reader says the middle dot.
    expect(rows[1].getAttribute('aria-label')).toMatch(/Møter deg, får 1 slag$/);
    expect(rows[1]).toHaveAttribute('data-extra-strokes', '1');
    expect(screen.queryByTestId('flight-row-strokes')).toBeNull();
  });

  it('an unknown setup is said straight out, and strokes can still be entered', () => {
    render(<HoleClient {...baseProps({ gameMode: 'mini_cup', miniCup: { setup: 'unknown', canEnterStrokes: true } })} />);
    expect(screen.getByTestId('mini-cup-line')).toHaveTextContent('Nettsiden kjenner ikke dette oppsettet ennå');
    expect(screen.getAllByTestId('flight-row').every((r) => !(r as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByTestId('rail-dock')).toBeInTheDocument();
  });

  it('no line in other formats', () => {
    render(<HoleClient {...baseProps()} />);
    expect(screen.queryByTestId('mini-cup-line')).toBeNull();
  });
});

// #3174: holes 1–9 are a game of their own on a split cup day, and the delivery on hole 18 locks both.
describe('HoleClient — a split cup day that starts on hole 10', () => {
  const at = (currentHole: number, front: number[] | null, frontDeliveredAt: string | null = null, status: 'active' | 'finished' = 'active') => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    vi.mocked(useSiblingScoredHoles).mockReturnValue(front && new Set(front));
    render(
      <HoleClient
        {...baseProps({
          currentHole,
          holeRange: { from: 10, to: 18 },
          myScoredHoles: BACK9_SCORED,
          entered: inTurn(BACK9_SCORED),
          holeStripSibling: {
            gameId: 'front',
            holes: FRONT9_SCORED,
            gameMode: 'greensome_matchplay',
            teamOwnerId: null,
            formerTeamRowOwnerIds: [],
            scoredHoles: front,
            mySubmittedAt: frontDeliveredAt,
            status,
          },
        })}
      />,
    );
    return screen.getAllByRole('link', { name: /^(Neste hull|Lever scorekort)/ }).map((link) => [link.textContent, link.getAttribute('href')]);
  };
  const deliver = ['Lever scorekort', '/games/g1/submit'];

  it('hole 18: hole 1 in the other game is next, with the delivery under it', () => {
    expect(at(18, [])).toEqual([['Neste hull · 1', '/games/front/holes/1'], deliver]);
  });

  // Nobody has to find hole 18 to deliver.
  it('hole 12 with all of 10–18 played: the same two buttons as hole 18', () => {
    expect(at(12, [])).toEqual([['Neste hull · 1', '/games/front/holes/1'], deliver]);
  });

  it('hole 12 delivers when holes 1–9 are begun', () => {
    expect(at(12, [1, 2, 3])).toEqual([deliver]);
  });

  it('hole 18 delivers when the organiser has finished the game with 1–9', () => {
    expect(at(18, [], null, 'finished')).toEqual([deliver]);
  });

  it.each<[string, number[] | null, string | null]>([
    ['holes 1–9 are begun', [1, 2, 3], null],
    ['holes 1–9 are played', FRONT9_SCORED, null],
    ['holes 1–9 are delivered', [], '2027-01-01T10:00:00Z'],
    ['nobody knows holes 1–9', null, null],
  ])('hole 18 delivers when %s', (_what, front, deliveredAt) => {
    expect(at(18, front, deliveredAt)).toEqual([deliver]);
  });
});

// #3174: the same day, at its end. Hole 9 is the last hole the group plays.
describe('HoleClient — hole 9 of a split cup day that started on hole 10', () => {
  const on9 = (back: number[] | null) => {
    withLocalRows([{ strokes: 4 }, undefined, undefined, undefined]);
    vi.mocked(useSiblingScoredHoles).mockReturnValue(back && new Set(back));
    const link = { gameId: 'back', holeNumber: 10, gameMode: 'best_ball' as const };
    render(
      <HoleClient
        {...baseProps({
          currentHole: 9,
          holeRange: { from: 1, to: 9 },
          myScoredHoles: FRONT9_SCORED,
          segmentSibling: link,
          broBridge: link,
        })}
      />,
    );
    return screen.getAllByRole('link', { name: /^(Videre til hull|Lever)/ }).map((a) => [a.textContent, a.getAttribute('href')]);
  };

  it.each<[string, number[] | null, [string, string]]>([
    ['10–18 are played', BACK9_SCORED, ['Lever scorekort', '/games/back/submit']],
    ['hole 14 is open', BACK9_SCORED.filter((hole) => hole !== 14), ['Videre til hull 14 · Best ball', '/games/back/holes/14']],
    ['nobody knows 10–18', null, ['Videre til hull 10 · Best ball', '/games/back/holes/10']],
  ])('when %s', (_what, back, link) => {
    expect(on9(back)).toEqual([link]);
  });
});

// #3174: the strip says «mangler score» about the holes the group has walked past, in the order it plays them.
describe('HoleClient — the hole strip', () => {
  /** The holes played from `start`, one minute apart. */
  const played = (start: number, count: number, skip: number[] = []) =>
    Array.from({ length: count }, (_, i) => [((start - 1 + i) % 18) + 1, i * 60_000] as const).filter(
      ([hole]) => !skip.includes(hole),
    );
  const missing = () =>
    screen.queryAllByLabelText(/^Hull \d+ – mangler score$/).map((el) => Number(el.textContent));
  const show = (currentHole: number, entered: (readonly [number, number])[], more: Partial<HoleClientProps> = {}) =>
    render(<HoleClient {...baseProps({ currentHole, entered, myScoredHoles: entered.map(([hole]) => hole), ...more })} />);

  it.each([
    ['from hole 10: hole 11 is skipped, and 1–9 are only left', 14, played(10, 4, [11]), [11]],
    ['from hole 10, now on hole 3: the hole skipped on the back nine', 3, played(10, 11, [14]), [14]],
    ['from hole 10, back on hole 14 after hole 2', 14, played(10, 11, [14]), []],
    ['nothing entered, standing on hole 10', 10, [], []],
    ['from hole 1: hole 2 is skipped', 12, played(1, 11, [2]), [2]],
    ['nothing entered, standing on hole 4', 4, [], [1, 2, 3]],
  ])('%s', (_what, currentHole, entered, expected) => {
    show(currentHole, entered);
    expect(missing()).toEqual(expected);
  });

  it('a shotgun start on hole 5', () => {
    show(8, played(5, 3, [6]), { startType: 'shotgun' });
    expect(missing()).toEqual([6]);
  });

  // The server's picture is from when the page was opened; the phone has the strokes without network.
  it('reads the times on the phone too', () => {
    vi.mocked(useLocalEntered).mockReturnValue(
      played(10, 11, [14]).map(([hole, at]) => ({ hole_number: hole, client_updated_at: new Date(at).toISOString() })),
    );
    show(14, [], { myScoredHoles: played(10, 11, [14]).map(([hole]) => hole) });
    expect(missing()).toEqual([]);
  });

  it('a split cup day from hole 10: 1–9 in the other game are not missing', () => {
    vi.mocked(useSiblingScoredHoles).mockReturnValue(new Set());
    show(13, played(10, 3, [11]), {
      holeRange: { from: 10, to: 18 },
      holeStripSibling: {
        gameId: 'front',
        holes: FRONT9_SCORED,
        gameMode: 'greensome_matchplay',
        teamOwnerId: null,
        formerTeamRowOwnerIds: [],
        scoredHoles: [],
        mySubmittedAt: null,
        status: 'active',
      },
    });
    expect(missing()).toEqual([11]);
  });
});

describe('HoleClient — Byttelag (#3209)', () => {
  const ids = ['u1', 'u2', 'u3', 'u4'];
  const mixedRound = (last: number, withdrawnUserIds: string[] = []): HoleClientProps['mixedRound'] => ({
    setup: 'known',
    // Singles on every hole: u1 meets u2, and u3 meets u4.
    config: buildMixedRoundConfig({
      parts: [{ from: 1, to: 18, game: 'singles', pairing: '12-34', per: 'hole', tie: 'none', points: 1 }],
    }),
    players: ids.map((userId, i) => ({
      userId,
      teamNumber: i + 1,
      flightNumber: 1,
      courseHandicap: userId === 'u2' ? 5 : 0,
    })),
    withdrawnUserIds,
    holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
    strokes: ids.flatMap((userId) =>
      Array.from({ length: last }, (_, i) => ({ userId, holeNumber: i + 1, strokes: 4, clientUpdatedAt: null })),
    ),
    names: { u1: 'Selma', u2: 'Aksel', u3: 'Tuva', u4: 'Even' },
  });
  const props = (over: Partial<HoleClientProps>) => baseProps({ gameMode: 'mixed_round', ...over });

  it('says who you meet under the hole number, and in every row', () => {
    render(<HoleClient {...props({ mixedRound: mixedRound(0) })} />);
    expect(screen.getByTestId('mini-cup-line')).toHaveTextContent('Du møter Aksel');
    const rows = screen.getAllByTestId('flight-row');
    expect(rows[1].querySelector('[data-testid="flight-row-match"]')?.textContent).toBe('Møter deg · får 1 slag');
    expect(rows[1]).toHaveAttribute('data-extra-strokes', '1');
  });

  it('says under the rows what a missing score does, while the match lacks one', () => {
    const round = mixedRound(0);
    if (round?.setup === 'known') {
      round.strokes = [{ userId: 'u1', holeNumber: 1, strokes: 4, clientUpdatedAt: null }];
    }
    render(<HoleClient {...props({ mixedRound: round })} />);
    expect(screen.getByTestId('mixed-round-hint')).toHaveTextContent('Hullet teller når begge har score.');
  });

  it('closes the entry when the setup is unknown', () => {
    localStorage.removeItem(ONBOARDING_KEY);
    render(<HoleClient {...props({ currentHole: 1, mixedRound: { setup: 'unknown' } })} />);
    expect(screen.queryByText(/Prøv dette/)).toBeNull();
    expect(screen.getByTestId('mini-cup-line')).toHaveTextContent('Nettsiden kjenner ikke dette oppsettet ennå');
    expect(screen.getByRole('button', { name: 'Tast inn scoren din' })).toBeDisabled();
    fireEvent.click(screen.getAllByTestId('flight-row')[0]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // Who has withdrawn comes with the page, and a refused stroke is how the hole
  // page learns that somebody has.
  it.each([
    ['Byttelag', () => props({ mixedRound: mixedRound(1) }), true],
    ['stroke play', () => baseProps(), false],
  ])('%s: the page is read again when the sync gives up a stroke', (_what, make, follows) => {
    vi.mocked(useRefreshOnRise).mockClear();
    vi.mocked(useGivenUpStrokeCount).mockReturnValue(3);
    render(<HoleClient {...make()} />);
    expect(vi.mocked(useRefreshOnRise).mock.calls.some(([value]) => value === 3)).toBe(follows);
    vi.mocked(useGivenUpStrokeCount).mockReturnValue(0);
  });

  it.each([
    [1, true],
    [null, false],
  ])('a withdrawn player in seat %s is offered the way back: %s', (myTeamNumber, offered) => {
    render(<HoleClient {...props({ mixedRound: mixedRound(1, ['u1']), withdrawn: true, selfWithdrawn: true, myTeamNumber })} />);
    expect(screen.queryByTestId('withdrawn-undo-link') !== null).toBe(offered);
  });
});
