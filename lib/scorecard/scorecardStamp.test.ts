import { describe, it, expect } from 'vitest';
import type { GameMode } from '@/lib/scoring/modes/types';
import { formatStampDate, resolveScorecardStamp, type StampPlayer } from './scorecardStamp';

const SIGNED_AT = '2026-09-27T12:32:00Z';
const WITHDRAWN_AT = '2026-09-27T11:00:00Z';

function player(
  user_id: string,
  flight_number: number | null,
  overrides: Partial<StampPlayer> = {},
): StampPlayer {
  return {
    user_id,
    flight_number,
    withdrawn_at: null,
    is_guest: false,
    submitted_at: null,
    submitted_by_user_id: null,
    approved_at: null,
    approved_by_user_id: null,
    name: `${user_id[0].toUpperCase()}${user_id.slice(1)} Nordmann`,
    nickname: null,
    ...overrides,
  };
}

/** Kari's card, delivered; five others so the game is not one flight. */
function roster(kari: Partial<StampPlayer> = {}, extra: StampPlayer[] = []): StampPlayer[] {
  return [
    player('kari', 1, { submitted_at: SIGNED_AT, ...kari }),
    player('anders', 1),
    player('ola', 1),
    player('per', 2),
    player('lise', 2),
    ...extra,
  ];
}

function stamp(
  players: StampPlayer[],
  opts: {
    gameMode?: GameMode;
    gameStatus?: string;
    requirePeerApproval?: boolean;
    markerName?: 'first' | 'full';
  } = {},
) {
  return resolveScorecardStamp({
    ownerUserId: 'kari',
    players,
    gameMode: opts.gameMode ?? 'stableford',
    gameStatus: opts.gameStatus ?? 'active',
    requirePeerApproval: opts.requirePeerApproval ?? true,
    markerName: opts.markerName,
  });
}

describe('resolveScorecardStamp — when there is a stamp', () => {
  it('gives no stamp before delivery', () => {
    expect(stamp(roster({ submitted_at: null }))).toBeNull();
  });

  it('gives no stamp to a withdrawn player', () => {
    expect(stamp(roster({ withdrawn_at: WITHDRAWN_AT }))).toBeNull();
  });

  it('gives no stamp when the owner is not in the roster', () => {
    expect(stamp(roster().filter((row) => row.user_id !== 'kari'))).toBeNull();
  });

  it('carries the delivery time through', () => {
    expect(stamp(roster())?.signedAt).toBe(SIGNED_AT);
  });

  it.each([
    { status: 'active', locked: false },
    { status: 'scheduled', locked: false },
    { status: 'finished', locked: true },
  ])('locked is $locked when the game is $status', ({ status, locked }) => {
    expect(stamp(roster(), { gameStatus: status })?.locked).toBe(locked);
  });
});

describe('resolveScorecardStamp — who signed', () => {
  it.each([
    { label: 'unknown deliverer', submittedBy: null },
    { label: 'the owner herself', submittedBy: 'kari' },
  ])('self for $label', ({ submittedBy }) => {
    expect(stamp(roster({ submitted_by_user_id: submittedBy }))?.signedBy).toEqual({ kind: 'self' });
  });

  it('names the flight mate who delivered for the owner (#2200)', () => {
    expect(stamp(roster({ submitted_by_user_id: 'ola' }))?.signedBy).toEqual({
      kind: 'other',
      fullName: 'Ola Nordmann',
    });
  });

  it('has no name for a deliverer outside the roster', () => {
    expect(stamp(roster({ submitted_by_user_id: 'ghost' }))?.signedBy).toEqual({
      kind: 'other',
      fullName: null,
    });
  });
});

describe('resolveScorecardStamp — approval line', () => {
  it('marker: a flight mate approved, by first name', () => {
    const players = roster({ approved_at: SIGNED_AT, approved_by_user_id: 'anders' });
    expect(stamp(players)?.approval).toEqual({ kind: 'marker', name: 'Anders' });
  });

  // #2385: the app's scorecard shows the marker's full name, as on the design
  // canvas. The web keeps the first name (the default).
  it('marker: the full name when asked for it, even with a nickname', () => {
    const players = roster({ approved_at: SIGNED_AT, approved_by_user_id: 'anders' });
    players[1] = { ...players[1], nickname: 'Andy' };
    expect(stamp(players, { markerName: 'full' })?.approval).toEqual({
      kind: 'marker',
      name: players[1].name,
    });
  });

  it('marker: the first name, not the nickname (#2813)', () => {
    const players = roster({ approved_at: SIGNED_AT, approved_by_user_id: 'anders' });
    players[1] = { ...players[1], nickname: 'Andy' };
    expect(stamp(players)?.approval).toEqual({ kind: 'marker', name: 'Anders' });
  });

  it('marker: the nickname for a marker without a name', () => {
    const players = roster({ approved_at: SIGNED_AT, approved_by_user_id: 'anders' });
    players[1] = { ...players[1], name: null, nickname: 'Andy' };
    expect(stamp(players)?.approval).toEqual({ kind: 'marker', name: 'Andy' });
  });

  it('marker: anyone in a one-flight game', () => {
    const players = [
      player('kari', null, { submitted_at: SIGNED_AT, approved_at: SIGNED_AT, approved_by_user_id: 'bob' }),
      player('bob', null),
    ];
    expect(stamp(players, { gameMode: 'solo_strokeplay' })?.approval).toEqual({
      kind: 'marker',
      name: 'Bob',
    });
  });

  it('marker: still the marker after withdrawing', () => {
    const players = roster({ approved_at: SIGNED_AT, approved_by_user_id: 'anders' });
    players[1] = { ...players[1], withdrawn_at: WITHDRAWN_AT };
    expect(stamp(players)?.approval).toEqual({ kind: 'marker', name: 'Anders' });
  });

  it('approved: a flight mate without any name is not passed off as the organizer', () => {
    const players = roster({ approved_at: SIGNED_AT, approved_by_user_id: 'anders' });
    players[1] = { ...players[1], name: null, nickname: null };
    expect(stamp(players)?.approval).toEqual({ kind: 'approved' });
  });

  it('organizer: the approver played in another flight', () => {
    const players = roster({ approved_at: SIGNED_AT, approved_by_user_id: 'per' });
    expect(stamp(players)?.approval).toEqual({ kind: 'organizer' });
  });

  it('organizer: the approver is not a player', () => {
    const players = roster({ approved_at: SIGNED_AT, approved_by_user_id: 'admin' });
    expect(stamp(players)?.approval).toEqual({ kind: 'organizer' });
  });

  it('approved: an older row without the approver id', () => {
    const players = roster({ approved_at: SIGNED_AT, approved_by_user_id: null });
    expect(stamp(players)?.approval).toEqual({ kind: 'approved' });
  });

  it('pending: approval is required and missing', () => {
    expect(stamp(roster(), { requirePeerApproval: true })?.approval).toEqual({ kind: 'pending' });
  });

  // #3174: a guest never approves, so the card waits for the organiser.
  it.each([
    ['the others in the flight are guests', { is_guest: true }, { is_guest: true }, null],
    ['one is a guest and the other has withdrawn', { is_guest: true }, { withdrawn_at: WITHDRAWN_AT }, null],
    ['the only other player delivered the card', { is_guest: true }, {}, 'ola'],
  ] as const)('pending, and nobody in the flight can approve: %s', (_why, anders, ola, deliveredBy) => {
    const players = roster({ submitted_by_user_id: deliveredBy }, [player('eva', 2)]).map((p) =>
      p.user_id === 'anders' ? { ...p, ...anders } : p.user_id === 'ola' ? { ...p, ...ola } : p,
    );
    expect(stamp(players)?.approval).toEqual({ kind: 'pending_no_peer' });
  });

  it('pending: one in the flight with an account is enough', () => {
    const players = roster().map((p) => (p.user_id === 'anders' ? { ...p, is_guest: true } : p));
    expect(stamp(players)?.approval).toEqual({ kind: 'pending' });
  });

  it('none: approval is not required and not given', () => {
    expect(stamp(roster(), { requirePeerApproval: false })?.approval).toEqual({ kind: 'none' });
  });

  it('an approval counts even when the game does not require one', () => {
    const players = roster({ approved_at: SIGNED_AT, approved_by_user_id: 'anders' });
    expect(stamp(players, { requirePeerApproval: false })?.approval).toEqual({
      kind: 'marker',
      name: 'Anders',
    });
  });

  it('a finished game waits for nobody: no pending line under a locked result', () => {
    const result = stamp(roster(), { gameStatus: 'finished', requirePeerApproval: true });
    expect(result?.approval).toEqual({ kind: 'none' });
    expect(result?.locked).toBe(true);
  });
});

// #2712: in a simulator league the card names a marker from the league, who is
// usually not in the flight (every player plays their own round). The stamp
// must not send the player looking for someone in the flight, nor call the
// marker the organiser.
describe('resolveScorecardStamp — simulator-league marker (#2712)', () => {
  /** Kari plays alone; Truls is her marker, outside the game. */
  function solo(kari: Partial<StampPlayer> = {}): StampPlayer[] {
    return [player('kari', 1, { submitted_at: SIGNED_AT, marker_user_id: 'truls', ...kari })];
  }

  it('pending: waits for the marker, not for someone in the flight', () => {
    const result = stamp(solo());
    expect(result?.approval).toEqual({ kind: 'league_marker_pending' });
    expect(result?.leagueMarker).toBe(true);
  });

  it('the marker outside the flight approved: the marker, not the organiser', () => {
    const result = stamp(solo({ approved_at: SIGNED_AT, approved_by_user_id: 'truls' }), {
      gameStatus: 'finished',
    });
    expect(result?.approval).toEqual({ kind: 'league_marker' });
    expect(result?.locked).toBe(true);
  });

  it('someone else approved in the marker\'s stead: the organiser', () => {
    const result = stamp(solo({ approved_at: SIGNED_AT, approved_by_user_id: 'anne' }), {
      gameStatus: 'finished',
    });
    expect(result?.approval).toEqual({ kind: 'organizer' });
  });

  it('a flight mate as marker keeps the named line', () => {
    const players = [
      player('kari', 1, {
        submitted_at: SIGNED_AT,
        marker_user_id: 'ola',
        approved_at: SIGNED_AT,
        approved_by_user_id: 'ola',
      }),
      player('ola', 1),
    ];
    expect(stamp(players, { markerName: 'full' })?.approval).toEqual({ kind: 'marker', name: 'Ola Nordmann' });
  });

  it('a flight mate approving instead of the named marker is the organiser', () => {
    const players = [
      player('kari', 1, {
        submitted_at: SIGNED_AT,
        marker_user_id: 'truls',
        approved_at: SIGNED_AT,
        approved_by_user_id: 'ola',
      }),
      player('ola', 1),
    ];
    expect(stamp(players)?.approval).toEqual({ kind: 'organizer' });
  });

  it('without a named marker nothing changes', () => {
    const result = stamp(roster());
    expect(result?.approval).toEqual({ kind: 'pending' });
    expect(result?.leagueMarker).toBe(false);
  });
});

// #2385: the date in the stamp is the canvas' short form, «27.09 · 14:32».
// The caller turns the instant into day, month, hour and minute in the time
// zone it shows (the app: the phone's own), so the form has one home.
describe('formatStampDate', () => {
  it('pads day, month, hour and minute to two digits', () => {
    expect(formatStampDate({ day: 27, month: 9, hour: 14, minute: 32 })).toBe('27.09 · 14:32');
    expect(formatStampDate({ day: 5, month: 1, hour: 9, minute: 4 })).toBe('05.01 · 09:04');
  });

  it('handles the ends of the day and the year', () => {
    expect(formatStampDate({ day: 1, month: 1, hour: 0, minute: 0 })).toBe('01.01 · 00:00');
    expect(formatStampDate({ day: 31, month: 12, hour: 23, minute: 59 })).toBe('31.12 · 23:59');
  });
});
