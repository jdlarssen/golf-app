import { describe, it, expect } from 'vitest';
import {
  buildGameInsertPayload,
  parseOsloDateTimeLocal,
  formatOsloDateTimeLocal,
  isTeeOffInPast,
  resolveTeeOffForSave,
  teeOffZoneFromForm,
  TEE_OFF_PAST_GRACE_MS,
} from './gamePayload';
import { offersNgfWeighting } from './formatSetupDefaults';
import { MIXED_ROUND_SETUP } from './__fixtures__/mixedRound';
import { buildMiniCupConfig } from './miniCup';

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(entries)) data.set(k, v);
  return data;
}

describe('parseOsloDateTimeLocal', () => {
  it('parses summer (CEST/+02:00) wall-clock to UTC', () => {
    // 2026-06-15 09:00 Oslo = 07:00 UTC
    expect(parseOsloDateTimeLocal('2026-06-15T09:00')).toBe(
      '2026-06-15T07:00:00.000Z',
    );
  });

  it('parses winter (CET/+01:00) wall-clock to UTC', () => {
    // 2026-12-15 09:00 Oslo = 08:00 UTC
    expect(parseOsloDateTimeLocal('2026-12-15T09:00')).toBe(
      '2026-12-15T08:00:00.000Z',
    );
  });

  it('throws on a malformed string', () => {
    expect(() => parseOsloDateTimeLocal('not a date')).toThrow();
  });

  it('resolves the ambiguous fall-back hour to post-transition CET (+01:00)', () => {
    // 2026-10-25 02:30 Europe/Oslo is ambiguous (DST ended at 03:00→02:00).
    // Implementation deliberately falls back to post-transition offset (+01:00):
    // 02:30 CET = 01:30 UTC.
    expect(parseOsloDateTimeLocal('2026-10-25T02:30')).toBe(
      '2026-10-25T01:30:00.000Z',
    );
  });
});

describe('formatOsloDateTimeLocal (#648)', () => {
  it('formats a UTC instant back to Oslo wall-clock in summer (CEST)', () => {
    // 07:00 UTC = 09:00 Oslo (CEST)
    expect(formatOsloDateTimeLocal('2026-06-15T07:00:00.000Z')).toBe('2026-06-15T09:00');
  });

  it('formats a UTC instant back to Oslo wall-clock in winter (CET)', () => {
    // 08:00 UTC = 09:00 Oslo (CET)
    expect(formatOsloDateTimeLocal('2026-12-15T08:00:00.000Z')).toBe('2026-12-15T09:00');
  });

  it('round-trips with parseOsloDateTimeLocal for any minute-aligned wall-clock', () => {
    for (const wall of ['2026-06-15T06:00', '2026-12-15T22:30', '2026-03-01T00:15']) {
      expect(formatOsloDateTimeLocal(parseOsloDateTimeLocal(wall))).toBe(wall);
    }
  });

  it('throws on an unparseable ISO string', () => {
    expect(() => formatOsloDateTimeLocal('not-a-date')).toThrow();
  });
});

describe('isTeeOffInPast (#902)', () => {
  // Fixed reference instant so the grace boundary is deterministic.
  const NOW = new Date('2026-06-23T12:00:00.000Z').getTime();
  const minutesFromNow = (m: number) =>
    new Date(NOW + m * 60_000).toISOString();

  it('grace margin is 5 minutes', () => {
    expect(TEE_OFF_PAST_GRACE_MS).toBe(5 * 60 * 1000);
  });

  it.each([
    // [label, teeOffIso, expectedInPast]
    ['10 min in the past → rejected', minutesFromNow(-10), true],
    ['just past the grace edge (5 min 1 s ago) → rejected', new Date(NOW - 5 * 60_000 - 1000).toISOString(), true],
    ['exactly at the grace edge (5 min ago) → accepted', minutesFromNow(-5), false],
    ['within grace (4 min ago) → accepted', minutesFromNow(-4), false],
    ['exactly now → accepted', minutesFromNow(0), false],
    ['in the future → accepted', minutesFromNow(120), false],
  ])('%s', (_label, iso, expected) => {
    expect(isTeeOffInPast(iso, NOW)).toBe(expected);
  });

  it('treats a malformed ISO string as not-in-past (handled upstream)', () => {
    expect(isTeeOffInPast('not-a-date', NOW)).toBe(false);
  });

  it('defaults nowMs to Date.now() — a far-past tee-off is in the past', () => {
    expect(isTeeOffInPast('2000-01-01T00:00:00.000Z')).toBe(true);
  });
});

describe('resolveTeeOffForSave (#2463)', () => {
  // Tue 23 Jun 2026 12:00Z = 14:00 in Oslo (summer time). The wall-clock
  // values below are Oslo, as the form posts them.
  const NOW = new Date('2026-06-23T12:00:00.000Z').getTime();
  const resolve = (
    raw: string,
    now: boolean,
    mode: 'draft' | 'publish' | 'update_scheduled',
  ) => resolveTeeOffForSave({ raw, now, mode, zone: 'Europe/Oslo', nowMs: NOW });

  it('«Nå» on publish is the moment the server publishes, with no past check', () => {
    expect(resolve('', true, 'publish')).toEqual({ ok: true, iso: '2026-06-23T12:00:00.000Z' });
    // A stale value in the field never wins over «Nå».
    expect(resolve('2026-06-23T09:00', true, 'publish')).toEqual({
      ok: true,
      iso: '2026-06-23T12:00:00.000Z',
    });
  });

  it('«Nå» in a draft saves no tee-off', () => {
    expect(resolve('', true, 'draft')).toEqual({ ok: true, iso: null });
    expect(resolve('2026-06-24T09:00', true, 'draft')).toEqual({ ok: true, iso: null });
  });

  it('«Nå» on a scheduled game is refused: the choice is not offered there', () => {
    expect(resolve('', true, 'update_scheduled')).toEqual({ ok: false, error: 'tee_off_required' });
    expect(resolve('2026-06-24T09:00', true, 'update_scheduled')).toEqual({
      ok: false,
      error: 'tee_off_required',
    });
  });

  it.each([
    ['publish', { ok: false, error: 'tee_off_required' }],
    ['update_scheduled', { ok: false, error: 'tee_off_required' }],
    ['draft', { ok: true, iso: null }],
  ] as const)('an empty tee-off on %s', (mode, expected) => {
    expect(resolve('', false, mode)).toEqual(expected);
    expect(resolve('   ', false, mode)).toEqual(expected);
  });

  it.each([
    ['publish', { ok: false, error: 'tee_off_required' }],
    ['update_scheduled', { ok: false, error: 'tee_off_required' }],
    ['draft', { ok: true, iso: null }],
  ] as const)('a malformed tee-off on %s', (mode, expected) => {
    expect(resolve('not-a-time', false, mode)).toEqual(expected);
  });

  it.each(['publish', 'update_scheduled', 'draft'] as const)(
    'a future tee-off on %s is the Oslo wall clock as UTC',
    (mode) => {
      expect(resolve(' 2026-06-24T09:00 ', false, mode)).toEqual({
        ok: true,
        iso: '2026-06-24T07:00:00.000Z',
      });
    },
  );

  it('the five-minute grace still holds for a chosen time', () => {
    // 13:55 Oslo is exactly five minutes ago: allowed.
    expect(resolve('2026-06-23T13:55', false, 'publish')).toEqual({
      ok: true,
      iso: '2026-06-23T11:55:00.000Z',
    });
    // 13:54 is six minutes ago: refused on publish and on a scheduled game.
    expect(resolve('2026-06-23T13:54', false, 'publish')).toEqual({
      ok: false,
      error: 'tee_off_in_past',
    });
    expect(resolve('2026-06-23T13:54', false, 'update_scheduled')).toEqual({
      ok: false,
      error: 'tee_off_in_past',
    });
    // A draft is not live, so it keeps a past time until it is published.
    expect(resolve('2026-06-23T13:54', false, 'draft')).toEqual({
      ok: true,
      iso: '2026-06-23T11:54:00.000Z',
    });
  });

  it('defaults nowMs to the clock', () => {
    const before = Date.now();
    const res = resolveTeeOffForSave({ raw: '', now: true, mode: 'publish', zone: 'Europe/Oslo' });
    expect(res.ok).toBe(true);
    const at = res.ok && res.iso ? Date.parse(res.iso) : Number.NaN;
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
  });

  it('reads the wall clock in the round\'s zone (#3099)', () => {
    // 10:00 in Dubai (UTC+4) is 06:00 UTC, not the 08:00 an Oslo reading gives.
    expect(
      resolveTeeOffForSave({
        raw: '2026-12-20T10:00',
        now: false,
        mode: 'publish',
        zone: 'Asia/Dubai',
        nowMs: Date.parse('2026-12-18T12:00:00.000Z'),
      }),
    ).toEqual({ ok: true, iso: '2026-12-20T06:00:00.000Z' });
  });

  it('checks «in the past» against the instant in the round\'s zone (#3099)', () => {
    // 15:00 in Dubai is 11:00 UTC, an hour before now: refused, although
    // 15:00 Oslo time (14:00 UTC) would still lie ahead.
    expect(
      resolveTeeOffForSave({
        raw: '2026-06-23T15:00',
        now: false,
        mode: 'publish',
        zone: 'Asia/Dubai',
        nowMs: NOW,
      }),
    ).toEqual({ ok: false, error: 'tee_off_in_past' });
  });
});

describe('teeOffZoneFromForm (#3099)', () => {
  const form = (zone?: string) => {
    const fd = new FormData();
    if (zone !== undefined) fd.set('timezone', zone);
    return fd;
  };

  it('takes the device zone the form posts', () => {
    expect(teeOffZoneFromForm(form('Asia/Dubai'))).toBe('Asia/Dubai');
  });

  it('gives Oslo for a missing, empty or unknown zone', () => {
    expect(teeOffZoneFromForm(form())).toBe('Europe/Oslo');
    expect(teeOffZoneFromForm(form(''))).toBe('Europe/Oslo');
    expect(teeOffZoneFromForm(form('Mars/Olympus'))).toBe('Europe/Oslo');
  });
});

describe('buildGameInsertPayload (draft mode)', () => {
  it('requires only name', () => {
    const result = buildGameInsertPayload(fd({ name: 'Vinter-cup' }), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.name).toBe('Vinter-cup');
    expect(result.course_id).toBeNull();
    expect(result.tee_box_id).toBeNull();
    expect(result.players).toEqual([]);
  });

  it('rejects empty name', () => {
    const result = buildGameInsertPayload(fd({ name: '   ' }), 'draft');
    expect(result.errorCode).toBe('name_required');
  });

  // #2258: «Shotgun-start». Only the checked value is a shotgun; a missing or
  // stale field is a first-tee start, also on the error payload.
  it.each([
    ['shotgun', 'shotgun'],
    ['first_tee', 'first_tee'],
    [undefined, 'first_tee'],
    ['on', 'first_tee'],
  ] as const)('start_type %j → %s', (raw, expected) => {
    const fields: Record<string, string> = { name: 'Lørdagsrunden' };
    if (raw !== undefined) fields.start_type = raw;
    expect(buildGameInsertPayload(fd(fields), 'draft').start_type).toBe(expected);
  });

  it('carries start_type on the error payload too', () => {
    expect(buildGameInsertPayload(fd({ name: ' ', start_type: 'shotgun' }), 'draft').start_type).toBe('shotgun');
  });

  it('accepts a partial player list without team-balance check', () => {
    const result = buildGameInsertPayload(
      fd({
        name: 'Test',
        player_0_id: 'u1', player_0_team: '1', player_0_flight: '1',
        player_1_id: 'u2', player_1_team: '1', player_1_flight: '1',
        player_2_id: 'u3', player_2_team: '2', player_2_flight: '1',
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(3);
  });

  it('still rejects duplicate players in draft mode', () => {
    const result = buildGameInsertPayload(
      fd({
        name: 'Test',
        player_0_id: 'u1', player_0_team: '1', player_0_flight: '1',
        player_1_id: 'u1', player_1_team: '2', player_1_flight: '1',
      }),
      'draft',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('coerces empty course/tee-box to null without error', () => {
    const result = buildGameInsertPayload(
      fd({ name: 'Test', course_id: '', tee_box_id: '' }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.course_id).toBeNull();
    expect(result.tee_box_id).toBeNull();
  });
});

describe('buildGameInsertPayload — startkontingent / payment_link (#1049)', () => {
  it('defaults to no entry fee (0) and null payment link when unset', () => {
    const result = buildGameInsertPayload(fd({ name: 'Test' }), 'draft');
    expect(result.entry_fee_kr).toBe(0);
    expect(result.payment_link).toBeNull();
  });

  it('parses a positive entry fee and its payment link', () => {
    const result = buildGameInsertPayload(
      fd({ name: 'Test', entry_fee_kr: '200', payment_link: '12345' }),
      'draft',
    );
    expect(result.entry_fee_kr).toBe(200);
    expect(result.payment_link).toBe('12345');
  });

  it('forces payment_link to null when there is no fee (stale link cannot leak)', () => {
    const result = buildGameInsertPayload(
      fd({ name: 'Test', entry_fee_kr: '0', payment_link: 'https://vipps.no/x' }),
      'draft',
    );
    expect(result.entry_fee_kr).toBe(0);
    expect(result.payment_link).toBeNull();
  });

  it('clamps a negative or non-numeric fee to 0 (feature off)', () => {
    expect(
      buildGameInsertPayload(fd({ name: 'T', entry_fee_kr: '-50' }), 'draft')
        .entry_fee_kr,
    ).toBe(0);
    expect(
      buildGameInsertPayload(fd({ name: 'T', entry_fee_kr: 'gratis' }), 'draft')
        .entry_fee_kr,
    ).toBe(0);
  });

  it('floors decimals and caps the fee at 100 000 (matches DB CHECK)', () => {
    expect(
      buildGameInsertPayload(fd({ name: 'T', entry_fee_kr: '199.9' }), 'draft')
        .entry_fee_kr,
    ).toBe(199);
    expect(
      buildGameInsertPayload(fd({ name: 'T', entry_fee_kr: '9999999' }), 'draft')
        .entry_fee_kr,
    ).toBe(100000);
  });

  it('trims the payment link and caps it at 200 chars', () => {
    const long = 'x'.repeat(300);
    const result = buildGameInsertPayload(
      fd({ name: 'T', entry_fee_kr: '100', payment_link: `  ${long}  ` }),
      'draft',
    );
    expect(result.payment_link).toHaveLength(200);
  });
});

describe('buildGameInsertPayload (publish mode)', () => {
  it('requires course', () => {
    const result = buildGameInsertPayload(fd({ name: 'Test' }), 'publish');
    expect(result.errorCode).toBe('course_required');
  });

  it('requires at least 2 players (min_players_for_mode)', () => {
    const result = buildGameInsertPayload(
      fd({ name: 'Test', course_id: 'c1', tee_box_id: 't1' }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('accepts a full balanced lineup of 8 players', () => {
    const entries: Record<string, string> = {
      name: 'Test', course_id: 'c1', tee_box_id: 't1',
    };
    for (let i = 0; i < 8; i++) {
      entries[`player_${i}_id`] = `u${i}`;
      entries[`player_${i}_team`] = String(Math.floor(i / 2) + 1);
      entries[`player_${i}_flight`] = String(Math.floor(i / 2) < 2 ? 1 : 2);
    }
    const result = buildGameInsertPayload(fd(entries), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(8);
    expect(result.mode_config).toMatchObject({ kind: 'best_ball', teams_count: 4 });
  });
});

describe('buildGameInsertPayload — best ball flexible team count (#374)', () => {
  // Hjelpefunksjon: bygger opp FormData for N spillere fordelt 2-2-2... på lag 1..N/2.
  function bestBallFd(count: number, opts: { unbalance?: boolean; oddCount?: boolean } = {}): FormData {
    const entries: Record<string, string> = {
      name: 'Test', course_id: 'c1', tee_box_id: 't1',
      hcp_allowance_pct: '90',
    };
    const total = opts.oddCount ? count : count;
    for (let i = 0; i < total; i++) {
      entries[`player_${i}_id`] = `u${i}`;
      // Default: balanced (spillerne 0,1 → lag 1; 2,3 → lag 2; osv.)
      const team = opts.unbalance
        ? 1                             // alle på lag 1 → ubalansert
        : Math.floor(i / 2) + 1;
      entries[`player_${i}_team`] = String(team);
      entries[`player_${i}_flight`] = String(team <= 2 ? 1 : 2);
    }
    return fd(entries);
  }

  it('publishes 4 players (2 teams of 2) — ok, teams_count = 2', () => {
    const result = buildGameInsertPayload(bestBallFd(4), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(4);
    expect(result.mode_config).toMatchObject({ kind: 'best_ball', teams_count: 2 });
  });

  it('publishes 6 players (3 teams of 2) — ok, teams_count = 3', () => {
    const result = buildGameInsertPayload(bestBallFd(6), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(6);
    expect(result.mode_config).toMatchObject({ kind: 'best_ball', teams_count: 3 });
  });

  it('publishes 2 players (1 team of 2) — ok, teams_count = 1', () => {
    const result = buildGameInsertPayload(bestBallFd(2), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(2);
    expect(result.mode_config).toMatchObject({ kind: 'best_ball', teams_count: 1 });
  });

  it('rejects 0 players at publish (min_players_for_mode)', () => {
    const result = buildGameInsertPayload(
      fd({ name: 'Test', course_id: 'c1', tee_box_id: 't1' }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('rejects unbalanced team (3 on team 1, 1 on team 2) — team_balance', () => {
    const entries: Record<string, string> = {
      name: 'Test', course_id: 'c1', tee_box_id: 't1',
    };
    // 3 spillere på lag 1, 1 spiller på lag 2 — ulovlig
    for (let i = 0; i < 4; i++) {
      entries[`player_${i}_id`] = `u${i}`;
      entries[`player_${i}_team`] = i < 3 ? '1' : '2';
      entries[`player_${i}_flight`] = '1';
    }
    const result = buildGameInsertPayload(fd(entries), 'publish');
    expect(result.errorCode).toBe('team_balance');
  });

  it('draft tolererer 4 spillere i ubalanse uten feil', () => {
    const result = buildGameInsertPayload(bestBallFd(4, { unbalance: true }), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(4);
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(fd({ name: 'Test' }), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(0);
  });
});

describe('buildGameInsertPayload — registration_mode / registration_type (#199)', () => {
  function regFd(extras: Record<string, string>): FormData {
    return fd({
      name: 'Selv-påmelding Cup',
      ...extras,
    });
  }

  it('defaulter til invite_only + solo når feltene mangler', () => {
    const result = buildGameInsertPayload(regFd({}), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.registration_mode).toBe('invite_only');
    expect(result.registration_type).toBe('solo');
  });

  it('aksepterer manual_approval + solo', () => {
    const result = buildGameInsertPayload(
      regFd({
        registration_mode: 'manual_approval',
        registration_type: 'solo',
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.registration_mode).toBe('manual_approval');
    expect(result.registration_type).toBe('solo');
  });

  it('aksepterer open + team for best_ball', () => {
    const result = buildGameInsertPayload(
      regFd({
        registration_mode: 'open',
        registration_type: 'team',
        game_mode: 'best_ball',
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.registration_mode).toBe('open');
    expect(result.registration_type).toBe('team');
  });

  it('aksepterer open + both for texas_scramble', () => {
    const result = buildGameInsertPayload(
      regFd({
        registration_mode: 'open',
        registration_type: 'both',
        game_mode: 'texas_scramble',
        texas_team_size: '4',
        texas_team_handicap_pct: '10',
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.registration_type).toBe('both');
  });

  it('rejecter ukjent registration_mode med bad_registration_mode', () => {
    const result = buildGameInsertPayload(
      regFd({ registration_mode: 'public' }),
      'draft',
    );
    expect(result.errorCode).toBe('bad_registration_mode');
  });

  it('rejecter ukjent registration_type med bad_registration_type', () => {
    const result = buildGameInsertPayload(
      regFd({ registration_type: 'group' }),
      'draft',
    );
    expect(result.errorCode).toBe('bad_registration_type');
  });

  it('rejecter team-påmelding på stableford (solo-modus)', () => {
    const result = buildGameInsertPayload(
      regFd({
        registration_type: 'team',
        game_mode: 'stableford',
      }),
      'draft',
    );
    expect(result.errorCode).toBe('team_registration_unsupported_mode');
  });

  it('rejecter both-påmelding på singles_matchplay (1v1)', () => {
    const result = buildGameInsertPayload(
      regFd({
        registration_type: 'both',
        game_mode: 'singles_matchplay',
      }),
      'draft',
    );
    expect(result.errorCode).toBe('team_registration_unsupported_mode');
  });

  it('rejecter team-påmelding på solo_strokeplay', () => {
    const result = buildGameInsertPayload(
      regFd({
        registration_type: 'team',
        game_mode: 'solo_strokeplay',
      }),
      'draft',
    );
    expect(result.errorCode).toBe('team_registration_unsupported_mode');
  });

  it('aksepterer solo-påmelding på stableford (defaulter til solo)', () => {
    const result = buildGameInsertPayload(
      regFd({
        registration_type: 'solo',
        game_mode: 'stableford',
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.registration_type).toBe('solo');
  });

  it('open-modus publish tolererer tom spiller-liste (best_ball)', () => {
    // For open / manual_approval er spillerne tenkt å melde seg på via
    // lenken etterpå. Mode-validatoren kjører i 'draft'-effective mode
    // slik at eksakt-8-regelen ikke gjelder ved publish.
    const result = buildGameInsertPayload(
      regFd({
        registration_mode: 'open',
        registration_type: 'solo',
        game_mode: 'best_ball',
        course_id: 'c1',
        tee_box_id: 't1',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([]);
  });

  it('manual_approval-modus publish tolererer 0 spillere på stableford', () => {
    const result = buildGameInsertPayload(
      regFd({
        registration_mode: 'manual_approval',
        game_mode: 'stableford',
        course_id: 'c1',
        tee_box_id: 't1',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([]);
  });

  it('invite_only-modus publish krever minst 2 spillere (best_ball)', () => {
    // Publish av best_ball uten spillere → min_players_for_mode (#374: fleksibel
    // lagstørrelse erstattet den hardkodede players_required-koden).
    const result = buildGameInsertPayload(
      regFd({
        registration_mode: 'invite_only',
        game_mode: 'best_ball',
        course_id: 'c1',
        tee_box_id: 't1',
      }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('open-modus publish håndhever fortsatt duplikat-spiller-regelen', () => {
    const result = buildGameInsertPayload(
      regFd({
        registration_mode: 'open',
        game_mode: 'stableford',
        course_id: 'c1',
        tee_box_id: 't1',
        player_0_id: 'dup',
        player_1_id: 'dup',
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });
});

describe('buildGameInsertPayload — klubb-turnering uten spillere (#2433)', () => {
  // A club tournament (`clubScoped`) with individual signup is invite_only in
  // the DB, but members sign up themselves, so the roster is optional at
  // publish — the same rule as open signup (rosterOptionalAtPublish).
  function clubFd(extras: Record<string, string>): FormData {
    return fd({
      name: 'Klubbmesterskap',
      course_id: 'c1',
      tee_box_id: 't1',
      registration_mode: 'invite_only',
      ...extras,
    });
  }

  it('stableford, 0 spillere, clubScoped → ingen feil, tom liste, lagret som invite_only', () => {
    const result = buildGameInsertPayload(
      clubFd({ game_mode: 'stableford' }),
      'publish',
      { clubScoped: true },
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([]);
    expect(result.registration_mode).toBe('invite_only');
  });

  it('best_ball, 0 spillere, clubScoped → ingen feil', () => {
    const result = buildGameInsertPayload(
      clubFd({ game_mode: 'best_ball' }),
      'publish',
      { clubScoped: true },
    );
    expect(result.errorCode).toBeUndefined();
  });

  it.each([
    ['clubScoped false', { clubScoped: false }],
    ['uten tredje argument', undefined],
  ] as const)('(vakt) stableford, 0 spillere, %s → min_players_for_mode', (_label, opts) => {
    const result = buildGameInsertPayload(
      clubFd({ game_mode: 'stableford' }),
      'publish',
      opts,
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('(vakt) texas med lag-påmelding, 0 spillere, clubScoped → samme feil som uten klubb', () => {
    const texas = {
      game_mode: 'texas_scramble',
      texas_team_size: '4',
      texas_team_handicap_pct: '10',
      registration_type: 'team',
    };
    const withoutClub = buildGameInsertPayload(clubFd(texas), 'publish');
    const withClub = buildGameInsertPayload(clubFd(texas), 'publish', {
      clubScoped: true,
    });
    expect(withoutClub.errorCode).toBe('min_players_for_mode');
    expect(withClub.errorCode).toBe('min_players_for_mode');
  });

  it('(vakt) clubScoped med to like spillere → duplicate_player', () => {
    const result = buildGameInsertPayload(
      clubFd({ game_mode: 'stableford', player_0_id: 'dup', player_1_id: 'dup' }),
      'publish',
      { clubScoped: true },
    );
    expect(result.errorCode).toBe('duplicate_player');
  });
});

describe('buildGameInsertPayload — mode discriminator (epic #41)', () => {
  it('defaults to best_ball when game_mode is missing (back-compat)', () => {
    // Form-feltet game_mode innføres først i fase 4 (GameForm UI). Inntil
    // velgeren er ute må payload-builderen falle tilbake til best-ball så
    // dagens admin-flyt ikke brekker.
    const entries: Record<string, string> = {
      name: 'Test', course_id: 'c1', tee_box_id: 't1',
    };
    for (let i = 0; i < 8; i++) {
      entries[`player_${i}_id`] = `u${i}`;
      entries[`player_${i}_team`] = String(Math.floor(i / 2) + 1);
      entries[`player_${i}_flight`] = String(Math.floor(i / 2) < 2 ? 1 : 2);
    }
    const result = buildGameInsertPayload(fd(entries), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('best_ball');
    expect(result.mode_config).toEqual({
      kind: 'best_ball',
      team_size: 2,
      teams_count: 4,
    });
  });

  it('rejects unknown game_mode with mode_required', () => {
    const result = buildGameInsertPayload(
      fd({ name: 'Test', game_mode: 'matchplay' }),
      'draft',
    );
    expect(result.errorCode).toBe('mode_required');
  });
});

describe('buildGameInsertPayload — stableford solo', () => {
  function stablefordFd(
    extras: Record<string, string> = {},
    playerIds: string[] = ['u1', 'u2'],
  ): FormData {
    const base: Record<string, string> = {
      name: 'Solo Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'stableford',
    };
    playerIds.forEach((id, i) => {
      base[`player_${i}_id`] = id;
    });
    return fd({ ...base, ...extras });
  }

  it('publishes stableford with 2 players, all team/flight null, mode_config solo', () => {
    const result = buildGameInsertPayload(stablefordFd(), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('stableford');
    expect(result.mode_config).toEqual({
      kind: 'stableford',
      team_size: 1,
      points_table: 'standard',
    });
    expect(result.players).toEqual([
      { user_id: 'u1', team_number: null, flight_number: null },
      { user_id: 'u2', team_number: null, flight_number: null },
    ]);
  });

  it('publishes stableford with a single solo player (min 1)', () => {
    // Stableford-modusen er solo — én spiller er nok så lenge admin har
    // valgt modusen eksplisitt. Best-ball-regelen om lag à 2 gjelder ikke.
    const result = buildGameInsertPayload(
      stablefordFd({}, ['u1']),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(1);
  });

  it('rejects stableford publish with 0 players (min_players_for_mode)', () => {
    // Tomt array er kun OK i draft-modus; publish trenger minst én spiller.
    const result = buildGameInsertPayload(
      stablefordFd({}, []),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('ignores stale team/flight inputs for stableford players', () => {
    // Hvis admin har byttet modus i UI-en uten å nullstille de tidligere
    // lag-tildelingene, skal builderen normalisere bort verdiene istedenfor
    // å feile — DB-CHECK krever team og flight null sammen for solo.
    const result = buildGameInsertPayload(
      stablefordFd({
        player_0_team: '1',
        player_0_flight: '1',
        player_1_team: '2',
        player_1_flight: '1',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players.every((p) => p.team_number === null)).toBe(true);
    expect(result.players.every((p) => p.flight_number === null)).toBe(true);
  });

  it('still rejects duplicate players in stableford publish', () => {
    const result = buildGameInsertPayload(
      stablefordFd({}, ['u1', 'u1']),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('draft-mode stableford tolerates 0 players', () => {
    const result = buildGameInsertPayload(
      stablefordFd({}, []),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([]);
  });
});

describe('buildGameInsertPayload — par-stableford (team_size=2 / 4BBB)', () => {
  /**
   * Helper for par-stableford-payloads. Tar et antall lag og fyller hver
   * lag-rad med to spillere (par-stableford krever EKSAKT 2 per lag).
   * Flight-nummer = team-nummer (samme rad) — par-stableford bruker ikke
   * flights uavhengig av lag, men DB-CHECK krever begge satt eller null
   * sammen, så vi mapper dem 1:1.
   */
  function teamStablefordFd(opts: {
    teams: number;
    extras?: Record<string, string>;
    /** Antall spillere per lag — default 2. Sett mindre for å teste team_balance. */
    playersPerTeam?: number;
  }): FormData {
    const { teams, extras = {}, playersPerTeam = 2 } = opts;
    const base: Record<string, string> = {
      name: 'Par Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'stableford',
      stableford_team_size: '2',
    };
    let slot = 0;
    for (let t = 1; t <= teams; t++) {
      for (let m = 0; m < playersPerTeam; m++) {
        const id = `u${t}_${m + 1}`;
        base[`player_${slot}_id`] = id;
        base[`player_${slot}_team`] = String(t);
        base[`player_${slot}_flight`] = String(t);
        slot += 1;
      }
    }
    return fd({ ...base, ...extras });
  }

  it('publishes par-stableford med 1 lag à 2 spillere → ok, mode_config team', () => {
    const result = buildGameInsertPayload(
      teamStablefordFd({ teams: 1 }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('stableford');
    expect(result.mode_config).toEqual({
      kind: 'stableford',
      team_size: 2,
      points_table: 'standard',
    });
    expect(result.players).toEqual([
      { user_id: 'u1_1', team_number: 1, flight_number: 1 },
      { user_id: 'u1_2', team_number: 1, flight_number: 1 },
    ]);
  });

  it('publishes par-stableford med 4 lag à 2 spillere → ok', () => {
    const result = buildGameInsertPayload(
      teamStablefordFd({ teams: 4 }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(8);
    // Sjekk at hver spiller har team og flight satt.
    expect(result.players.every((p) => p.team_number !== null)).toBe(true);
    expect(result.players.every((p) => p.flight_number !== null)).toBe(true);
  });

  it('rejecter par-stableford publish med 1 spiller på et lag (team_balance)', () => {
    const result = buildGameInsertPayload(
      teamStablefordFd({ teams: 1, playersPerTeam: 1 }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('rejecter par-stableford publish med 0 lag (min_players_for_mode)', () => {
    const result = buildGameInsertPayload(
      teamStablefordFd({ teams: 0 }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('rejecter par-stableford med duplikat spiller', () => {
    const result = buildGameInsertPayload(
      teamStablefordFd({
        teams: 1,
        extras: {
          player_0_id: 'dup',
          player_1_id: 'dup',
        },
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('draft-mode par-stableford tolerer ufullstendige lag', () => {
    // Draft tillater partial state — 1 spiller på et lag skal IKKE feile.
    const result = buildGameInsertPayload(
      teamStablefordFd({ teams: 1, playersPerTeam: 1 }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(1);
    expect(result.mode_config).toEqual({
      kind: 'stableford',
      team_size: 2,
      points_table: 'standard',
    });
  });

  it('draft-mode par-stableford tolerer 0 spillere', () => {
    const result = buildGameInsertPayload(
      teamStablefordFd({ teams: 0 }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([]);
  });

  it('par-stableford uten team-nummer på en spiller → bad_team', () => {
    const result = buildGameInsertPayload(
      teamStablefordFd({
        teams: 1,
        extras: {
          player_0_team: '', // tom team-verdi
        },
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_team');
  });

  it('par-stableford defaulter til solo (team_size=1) hvis feltet mangler', () => {
    // Bakoverkompatibilitet: hvis form-en ikke sender stableford_team_size,
    // antar vi solo (eksisterende oppførsel). Test setter alle andre felter
    // som om det var solo og forventer solo mode_config.
    const result = buildGameInsertPayload(
      fd({
        name: 'Solo Cup',
        course_id: 'c1',
        tee_box_id: 't1',
        game_mode: 'stableford',
        player_0_id: 'u1',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual({
      kind: 'stableford',
      team_size: 1,
      points_table: 'standard',
    });
  });

  it('par-stableford ignorerer ugyldig stableford_team_size og defaulter til solo', () => {
    // Defensivt: ukjent verdi (f.eks. fra DevTools-tampering) defaulter til
    // solo, ikke en exception. Solo-validatoren skal akseptere payloaden.
    const result = buildGameInsertPayload(
      fd({
        name: 'Solo Cup',
        course_id: 'c1',
        tee_box_id: 't1',
        game_mode: 'stableford',
        stableford_team_size: '7',
        player_0_id: 'u1',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual({
      kind: 'stableford',
      team_size: 1,
      points_table: 'standard',
    });
  });
});

describe('buildGameInsertPayload — singles_matchplay (epic #45)', () => {
  /**
   * Helper for matchplay-payloads. Bygger en form med game_mode=singles_matchplay
   * og spillere fordelt på sider — én entry per spiller med team_number=side.
   */
  function matchplayFd(opts: {
    sides?: Array<{ userId: string; side: number }>;
    extras?: Record<string, string>;
  }): FormData {
    const { sides = [], extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Match Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'singles_matchplay',
    };
    sides.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.side);
      base[`player_${i}_flight`] = String(p.side);
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 2 spillere på side 1 og 2 → ok, mode_config matchplay', () => {
    const result = buildGameInsertPayload(
      matchplayFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('singles_matchplay');
    expect(result.mode_config).toEqual({
      kind: 'singles_matchplay',
      team_size: 1,
      teams_count: 2,
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 2, flight_number: 2 },
    ]);
  });

  it('publish med begge spillere på side 1 → team_balance', () => {
    const result = buildGameInsertPayload(
      matchplayFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('publish med 1 spiller → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      matchplayFd({ sides: [{ userId: 'a', side: 1 }] }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 0 spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      matchplayFd({ sides: [] }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 3 spillere → too_many_players_for_mode', () => {
    const result = buildGameInsertPayload(
      matchplayFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 2 },
          { userId: 'c', side: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('publish med duplikat spiller → duplicate_player', () => {
    const result = buildGameInsertPayload(
      matchplayFd({
        sides: [
          { userId: 'dup', side: 1 },
          { userId: 'dup', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('publish med ugyldig side (3) → bad_team', () => {
    const result = buildGameInsertPayload(
      matchplayFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 3 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_team');
  });

  it('publish med tom team-verdi → bad_team', () => {
    const result = buildGameInsertPayload(
      matchplayFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 2 },
        ],
        extras: { player_1_team: '' },
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_team');
  });

  it('draft tolererer 1 spiller (ufullstendig matchplay-oppsett)', () => {
    const result = buildGameInsertPayload(
      matchplayFd({ sides: [{ userId: 'a', side: 1 }] }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(1);
    expect(result.mode_config).toEqual({
      kind: 'singles_matchplay',
      team_size: 1,
      teams_count: 2,
    });
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(
      matchplayFd({ sides: [] }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([]);
  });

  it('draft tolererer begge spillere på samme side (publish ville feilet)', () => {
    // Draft skal IKKE feile på side-balansen — admin kan være halvveis i
    // å sette opp matchen. Publish vil fortsatt blokkere.
    const result = buildGameInsertPayload(
      matchplayFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
        ],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(2);
  });

  it('flight_number = team_number for matchplay-spillere (DB-CHECK)', () => {
    // game_players_team_flight_consistency krever begge satt eller null
    // sammen. Matchplay-validatoren speiler par-stableford-mønsteret og
    // setter flight = team.
    const result = buildGameInsertPayload(
      matchplayFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players[0].flight_number).toBe(1);
    expect(result.players[1].flight_number).toBe(2);
  });
});

describe('buildGameInsertPayload — solo_strokeplay (epic #46)', () => {
  /**
   * Helper for solo strokeplay-payloads. Speiler stablefordFd-mønsteret:
   * solo-modus, ingen lag/flight-tilordning, kun spillere som flate slots.
   */
  function strokeplayFd(
    extras: Record<string, string> = {},
    playerIds: string[] = ['u1', 'u2'],
  ): FormData {
    const base: Record<string, string> = {
      name: 'Slagspill Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'solo_strokeplay',
    };
    playerIds.forEach((id, i) => {
      base[`player_${i}_id`] = id;
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 2 spillere → ok, mode_config korrekt, alle team/flight null', () => {
    const result = buildGameInsertPayload(strokeplayFd(), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('solo_strokeplay');
    expect(result.mode_config).toEqual({
      kind: 'solo_strokeplay',
      team_size: 1,
    });
    expect(result.players).toEqual([
      { user_id: 'u1', team_number: null, flight_number: null },
      { user_id: 'u2', team_number: null, flight_number: null },
    ]);
  });

  it('publish med 1 spiller → ok (én spiller er nok så lenge admin valgte modusen)', () => {
    const result = buildGameInsertPayload(strokeplayFd({}, ['u1']), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(1);
  });

  it('publish med 0 spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(strokeplayFd({}, []), 'publish');
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(strokeplayFd({}, []), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([]);
  });

  it('rejecter duplikat spiller', () => {
    const result = buildGameInsertPayload(
      strokeplayFd({}, ['u1', 'u1']),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('ignorerer stale team/flight inputs (normaliserer til null)', () => {
    // Hvis admin har byttet modus i UI-en uten å nullstille tidligere
    // lag-tildelinger, skal builderen normalisere bort verdiene — DB-CHECK
    // krever team og flight null sammen for solo.
    const result = buildGameInsertPayload(
      strokeplayFd({
        player_0_team: '1',
        player_0_flight: '1',
        player_1_team: '2',
        player_1_flight: '1',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players.every((p) => p.team_number === null)).toBe(true);
    expect(result.players.every((p) => p.flight_number === null)).toBe(true);
  });
});

describe('buildGameInsertPayload — bingo_bango_bongo (issue #277)', () => {
  /**
   * Helper for BBB-payloads. Individuell modus (2–4 spillere), ingen lag/
   * flight-tilordning. Speiler strokeplayFd-mønsteret. Disse testene fanger
   * spesielt parseGameMode-whitelisten: uten 'bingo_bango_bongo' der ville
   * game_mode bli null og payloaden feile med mode_required før validatoren.
   */
  function bbbFd(
    extras: Record<string, string> = {},
    playerIds: string[] = ['u1', 'u2', 'u3'],
  ): FormData {
    const base: Record<string, string> = {
      name: 'Bingo-runde',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'bingo_bango_bongo',
    };
    playerIds.forEach((id, i) => {
      base[`player_${i}_id`] = id;
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 3 spillere → ok, mode_config korrekt, alle team/flight null', () => {
    const result = buildGameInsertPayload(bbbFd(), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('bingo_bango_bongo');
    expect(result.mode_config).toEqual({
      kind: 'bingo_bango_bongo',
      team_size: 1,
    });
    expect(result.players).toEqual([
      { user_id: 'u1', team_number: null, flight_number: null },
      { user_id: 'u2', team_number: null, flight_number: null },
      { user_id: 'u3', team_number: null, flight_number: null },
    ]);
  });

  it('publish med 4 spillere → ok', () => {
    const result = buildGameInsertPayload(
      bbbFd({}, ['u1', 'u2', 'u3', 'u4']),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(4);
  });

  it('publish med 1 spiller → min_players_for_mode', () => {
    const result = buildGameInsertPayload(bbbFd({}, ['u1']), 'publish');
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  // One flight: the points are one row per hole and game, so a second flight
  // would write over the first. The database holds the same ceiling (0249).
  it('publish med 5 spillere → too_many_players_for_mode (én flight)', () => {
    const result = buildGameInsertPayload(
      bbbFd({}, ['u1', 'u2', 'u3', 'u4', 'u5']),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('publish med 16 spillere → too_many_players_for_mode (grensen fra #460 er borte)', () => {
    const result = buildGameInsertPayload(
      bbbFd({}, Array.from({ length: 16 }, (_, i) => `u${i}`)),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(bbbFd({}, []), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([]);
  });

  it('rejecter duplikat spiller', () => {
    const result = buildGameInsertPayload(
      bbbFd({}, ['u1', 'u1']),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });
});

describe('buildGameInsertPayload — texas_scramble (issue #44)', () => {
  /**
   * Helper for Texas-scramble-payloads. Bygger en form med game_mode=texas_scramble,
   * angitt lagstørrelse og handicap-prosent, og en flat liste av spillere med
   * team_number. flight settes til samme verdi som team i validatoren — vi
   * trenger ikke sende player_${i}_flight i form-en.
   */
  function texasFd(opts: {
    teamSize?: '2' | '3' | '4' | '5' | '';
    handicapPct?: string;
    players?: Array<{ userId: string; team: number }>;
    extras?: Record<string, string>;
  }): FormData {
    const {
      teamSize = '4',
      handicapPct = '10',
      players = [],
      extras = {},
    } = opts;
    const base: Record<string, string> = {
      name: 'Firma Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'texas_scramble',
      texas_team_size: teamSize,
      texas_team_handicap_pct: handicapPct,
    };
    players.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.team);
    });
    return fd({ ...base, ...extras });
  }

  // #2479: the teams' names.
  describe('team_names (#2479)', () => {
    const four = [
      { userId: 'a', team: 1 },
      { userId: 'b', team: 1 },
      { userId: 'c', team: 2 },
      { userId: 'd', team: 2 },
    ];
    const build = (extras: Record<string, string>) =>
      buildGameInsertPayload(texasFd({ teamSize: '2', handicapPct: '25', players: four, extras }), 'publish');

    it('keeps the named teams that have players, trimmed, as text keys', () => {
      const result = build({ team_name_1: '  Slicerne ', team_name_2: '', team_name_3: 'Tomme' });
      expect(result.errorCode).toBeUndefined();
      expect(result.team_names).toEqual({ '1': 'Slicerne' });
    });

    it('no names gives {}', () => {
      expect(build({}).team_names).toEqual({});
    });

    it('2 characters → team_name_too_short, 41 → team_name_too_long, 40 → ok', () => {
      expect(build({ team_name_1: 'ab' }).errorCode).toBe('team_name_too_short');
      expect(build({ team_name_1: 'x'.repeat(41) }).errorCode).toBe('team_name_too_long');
      expect(build({ team_name_1: 'x'.repeat(40) }).team_names).toEqual({ '1': 'x'.repeat(40) });
    });

    it('a field that is not team_name_<team with players> is ignored, also when too short', () => {
      const result = build({ team_name_0: 'Null', team_name_x: 'Bokstav', team_name_3: 'ab' });
      expect(result.errorCode).toBeUndefined();
      expect(result.team_names).toEqual({});
    });

    it('a format without teams of two keeps no names (singles matchplay)', () => {
      const form = fd({
        name: 'Duell',
        course_id: 'c1',
        tee_box_id: 't1',
        game_mode: 'singles_matchplay',
        player_0_id: 'a',
        player_0_team: '1',
        player_1_id: 'b',
        player_1_team: '2',
        team_name_1: 'Slicerne',
      });
      const result = buildGameInsertPayload(form, 'publish');
      expect(result.errorCode).toBeUndefined();
      expect(result.team_names).toEqual({});
    });

    it('reads the fields with get() only (the app feeds a get/getAll shim)', () => {
      const form = texasFd({ teamSize: '2', handicapPct: '25', players: four, extras: { team_name_2: 'Gutta' } });
      // The app's `asSharedFormData` has only these two; the cast stands in for it.
      const shim = { get: (k: string) => form.get(k), getAll: (k: string) => form.getAll(k) } as unknown as FormData;
      expect(buildGameInsertPayload(shim, 'publish').team_names).toEqual({ '2': 'Gutta' });
    });
  });

  it('publish med 2 lag à 2 spillere (team_size=2) → ok', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '2',
        handicapPct: '25',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 2 },
          { userId: 'd', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('texas_scramble');
    expect(result.mode_config).toEqual({
      kind: 'texas_scramble',
      team_size: 2,
      teams_count: 2,
      team_handicap_pct: 25,
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ]);
  });

  it('publish med 2 lag à 4 spillere (team_size=4) → ok', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '4',
        handicapPct: '10',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
          { userId: 'd', team: 1 },
          { userId: 'e', team: 2 },
          { userId: 'f', team: 2 },
          { userId: 'g', team: 2 },
          { userId: 'h', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual({
      kind: 'texas_scramble',
      team_size: 4,
      teams_count: 2,
      team_handicap_pct: 10,
    });
    expect(result.players).toHaveLength(8);
  });

  it('publish med ubalansert lag (3 av 4) → team_balance', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '4',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
          { userId: 'd', team: 2 },
          { userId: 'e', team: 2 },
          { userId: 'f', team: 2 },
          { userId: 'g', team: 2 },
          { userId: 'h', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('publish med 4 lag à 3 (12 spillere, 15 %) → ok (#2009)', () => {
    const players = Array.from({ length: 12 }, (_, i) => ({
      userId: `p${i}`,
      team: Math.floor(i / 3) + 1,
    }));
    const result = buildGameInsertPayload(
      texasFd({ teamSize: '3', handicapPct: '15', players }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(12);
    expect(result.mode_config).toEqual({
      kind: 'texas_scramble',
      team_size: 3,
      teams_count: 4,
      team_handicap_pct: 15,
    });
  });

  it('publish med desimal-prosent (26.67 = 80 % av snittet på 3-mannslag) → ok (#2009)', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '3',
        handicapPct: '26.67',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toMatchObject({ team_handicap_pct: 26.67 });
  });

  it('publish med 4 lag à 4 (16 spillere) → ok — taket er 16 (#2009)', () => {
    const players = Array.from({ length: 16 }, (_, i) => ({
      userId: `p${i}`,
      team: Math.floor(i / 4) + 1,
    }));
    const result = buildGameInsertPayload(
      texasFd({ teamSize: '4', players }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(16);
  });

  it('publish med 41 spillere → too_many_players_for_mode, ikke stille kutt (#2009, #2148)', () => {
    const players = Array.from({ length: 41 }, (_, i) => ({
      userId: `p${i}`,
      team: Math.min(Math.floor(i / 4) + 1, 10),
    }));
    const result = buildGameInsertPayload(
      texasFd({ teamSize: '4', players }),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('publish med 10 spillere på 3-mannslag (3/3/3/1) → team_balance', () => {
    // #2569: 11 à 3 er 3/3/3/2 og publiseres nå. 10 gir et lag på én.
    const players = Array.from({ length: 10 }, (_, i) => ({
      userId: `p${i}`,
      team: Math.floor(i / 3) + 1,
    }));
    const result = buildGameInsertPayload(
      texasFd({ teamSize: '3', players }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('publish med ugyldig team_size (5) → unsupported_mode_size_combo', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '5',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('unsupported_mode_size_combo');
  });

  it('publish uten texas_team_size → unsupported_mode_size_combo', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '' as unknown as '2',
        players: [{ userId: 'a', team: 1 }],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('unsupported_mode_size_combo');
  });

  it('publish med handicap_pct utenfor 0-100 → bad_allowance', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '2',
        handicapPct: '150',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish med handicap_pct=0 (gross-modus) → ok', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '2',
        handicapPct: '0',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'texas_scramble') {
      expect(result.mode_config.team_handicap_pct).toBe(0);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  // #2566: taket er 100 % av lagets snitt, lagret som prosent av summen —
  // 50 på et 2-mannslag. 100 av summen (200 % av snittet) avvises nå.
  it('publish med handicap_pct=50 på 2-mannslag (100 % av snittet) → ok', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '2',
        handicapPct: '50',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'texas_scramble') {
      expect(result.mode_config.team_handicap_pct).toBe(50);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish med handicap_pct=50.01 på 2-mannslag (over snittet) → bad_allowance (#2566)', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '2',
        handicapPct: '50.01',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('3-mannslag: 33.34 (over det avrundede taket) → bad_allowance, 33.33 → ok (#2566)', () => {
    const players = [
      { userId: 'a', team: 1 },
      { userId: 'b', team: 1 },
      { userId: 'c', team: 1 },
    ];
    expect(
      buildGameInsertPayload(texasFd({ teamSize: '3', handicapPct: '33.34', players }), 'publish').errorCode,
    ).toBe('bad_allowance');
    expect(
      buildGameInsertPayload(texasFd({ teamSize: '3', handicapPct: '33.33', players }), 'publish').errorCode,
    ).toBeUndefined();
  });

  it('åpen påmelding med tom liste (draft-stien ved publish): over taket → bad_allowance, på taket → ok (#2566)', () => {
    const open = { registration_mode: 'open' };
    expect(
      buildGameInsertPayload(texasFd({ teamSize: '2', handicapPct: '50.01', extras: open }), 'publish').errorCode,
    ).toBe('bad_allowance');
    const onCap = buildGameInsertPayload(texasFd({ teamSize: '2', handicapPct: '50', extras: open }), 'publish');
    expect(onCap.errorCode).toBeUndefined();
    expect(onCap.registration_mode).toBe('open');
    expect(onCap.players).toEqual([]);
  });

  it('publish med handicap_pct=50 på 3-mannslag (150 % av snittet) → bad_allowance (#2566)', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '3',
        handicapPct: '50',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish med ingen spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      texasFd({ teamSize: '2', players: [] }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med duplikat spiller → duplicate_player', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '2',
        players: [
          { userId: 'dup', team: 1 },
          { userId: 'dup', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('publish med ugyldig team (0 eller negativ) → bad_team', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '2',
        players: [
          { userId: 'a', team: 0 },
          { userId: 'b', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_team');
  });

  it('flight_number = team_number for Texas-spillere (DB-CHECK consistency)', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '2',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 7 },
          { userId: 'd', team: 7 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players[0]).toMatchObject({ team_number: 1, flight_number: 1 });
    expect(result.players[2]).toMatchObject({ team_number: 7, flight_number: 7 });
  });

  it('draft tolererer ufullstendige lag', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '4',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
        ],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(2);
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(
      texasFd({ teamSize: '2', players: [] }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([]);
  });

  it('draft krever fortsatt gyldig team_size og handicap_pct', () => {
    // Texas-spesifikke konfig-felt må være korrekte selv i draft —
    // de er forutsetninger for at noe annet skal gi mening.
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '5',
        players: [],
      }),
      'draft',
    );
    expect(result.errorCode).toBe('unsupported_mode_size_combo');
  });

  it('teams_count beregnes som unike team_numbers i payload', () => {
    const result = buildGameInsertPayload(
      texasFd({
        teamSize: '2',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 5 },
          { userId: 'd', team: 5 },
          { userId: 'e', team: 12 },
          { userId: 'f', team: 12 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'texas_scramble') {
      expect(result.mode_config.teams_count).toBe(3);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });
});

describe('buildGameInsertPayload — ambrose (issue #284)', () => {
  /**
   * Helper for Ambrose-payloads. Mekanisk lik texasFd, men game_mode=ambrose og
   * ambrose_*-feltnavn. Ambrose-defaulten er standard Ambrose-formel (÷ 2×lag-
   * størrelse): 25 % for 2-mannslag, 12,5 % for 4-mannslag — fraksjonell pct
   * må passere validatoren.
   */
  function ambroseFd(opts: {
    teamSize?: '2' | '3' | '4' | '5';
    handicapPct?: string;
    players?: Array<{ userId: string; team: number }>;
    extras?: Record<string, string>;
  }): FormData {
    const { teamSize = '4', handicapPct = '12.5', players = [], extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Klubb Ambrose',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'ambrose',
      ambrose_team_size: teamSize,
      ambrose_team_handicap_pct: handicapPct,
    };
    players.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.team);
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 2 lag à 2 spillere (team_size=2, 25 %) → ok', () => {
    const result = buildGameInsertPayload(
      ambroseFd({
        teamSize: '2',
        handicapPct: '25',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 2 },
          { userId: 'd', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('ambrose');
    expect(result.mode_config).toEqual({
      kind: 'ambrose',
      team_size: 2,
      teams_count: 2,
      team_handicap_pct: 25,
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ]);
  });

  it('publish med 4-mannslag aksepterer fraksjonell 12,5 % (Ambrose-default)', () => {
    const result = buildGameInsertPayload(
      ambroseFd({
        teamSize: '4',
        handicapPct: '12.5',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
          { userId: 'd', team: 1 },
          { userId: 'e', team: 2 },
          { userId: 'f', team: 2 },
          { userId: 'g', team: 2 },
          { userId: 'h', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual({
      kind: 'ambrose',
      team_size: 4,
      teams_count: 2,
      team_handicap_pct: 12.5,
    });
    expect(result.players).toHaveLength(8);
  });

  it('publish med ubalansert lag → team_balance', () => {
    const result = buildGameInsertPayload(
      ambroseFd({
        teamSize: '2',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('3-mannslag godtas (#2009) — 2 lag à 3 med formel-default 16,7 %', () => {
    const result = buildGameInsertPayload(
      ambroseFd({
        teamSize: '3',
        handicapPct: '16.7',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
          { userId: 'd', team: 2 },
          { userId: 'e', team: 2 },
          { userId: 'f', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual({
      kind: 'ambrose',
      team_size: 3,
      teams_count: 2,
      team_handicap_pct: 16.7,
    });
  });

  it('ugyldig lagstørrelse (5) avvises → unsupported_mode_size_combo', () => {
    const result = buildGameInsertPayload(
      ambroseFd({ teamSize: '5', players: [{ userId: 'a', team: 1 }] }),
      'publish',
    );
    expect(result.errorCode).toBe('unsupported_mode_size_combo');
  });

  it('pct utenfor range (101) → bad_allowance', () => {
    const result = buildGameInsertPayload(
      ambroseFd({
        teamSize: '2',
        handicapPct: '101',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('draft tolererer partial state (ufullstendige lag)', () => {
    const result = buildGameInsertPayload(
      ambroseFd({
        teamSize: '4',
        players: [{ userId: 'a', team: 1 }],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('ambrose');
  });
});

describe('buildGameInsertPayload — florida_scramble (issue #283)', () => {
  /**
   * Helper for Florida-payloads. Mekanisk lik ambroseFd, men game_mode=florida_scramble
   * og florida_*-feltnavn. Default: 3-mannslag @ 15 %.
   */
  function floridaFd(opts: {
    teamSize?: '3' | '4' | '2';
    handicapPct?: string;
    players?: Array<{ userId: string; team: number }>;
    extras?: Record<string, string>;
  }): FormData {
    const { teamSize = '3', handicapPct = '15', players = [], extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Klubb Florida',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'florida_scramble',
      florida_team_size: teamSize,
      florida_team_handicap_pct: handicapPct,
    };
    players.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.team);
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 1 lag à 3 spillere (team_size=3, 15 %) → ok', () => {
    const result = buildGameInsertPayload(
      floridaFd({
        teamSize: '3',
        handicapPct: '15',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('florida_scramble');
    expect(result.mode_config).toEqual({
      kind: 'florida_scramble',
      team_size: 3,
      teams_count: 1,
      team_handicap_pct: 15,
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 1, flight_number: 1 },
    ]);
  });

  it('publish med 4-mannslag (team_size=4, 10 %) → ok', () => {
    const result = buildGameInsertPayload(
      floridaFd({
        teamSize: '4',
        handicapPct: '10',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
          { userId: 'd', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual({
      kind: 'florida_scramble',
      team_size: 4,
      teams_count: 1,
      team_handicap_pct: 10,
    });
  });

  it('publish med ubalansert lag → team_balance', () => {
    const result = buildGameInsertPayload(
      floridaFd({
        teamSize: '3',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('2-mannslag avvises → unsupported_mode_size_combo', () => {
    const result = buildGameInsertPayload(
      floridaFd({ teamSize: '2', players: [{ userId: 'a', team: 1 }] }),
      'publish',
    );
    expect(result.errorCode).toBe('unsupported_mode_size_combo');
  });

  it('pct utenfor range (101) → bad_allowance', () => {
    const result = buildGameInsertPayload(
      floridaFd({
        teamSize: '3',
        handicapPct: '101',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('draft tolererer partial state (ufullstendige lag)', () => {
    const result = buildGameInsertPayload(
      floridaFd({
        teamSize: '3',
        players: [{ userId: 'a', team: 1 }],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('florida_scramble');
  });
});

describe('buildGameInsertPayload — fourball_matchplay (issue #217, fase 2 av #47)', () => {
  /**
   * Helper for fourball-payloads. Bygger en form med game_mode=fourball_matchplay,
   * spillere fordelt 2-2 på sidene, og default allowance 85 (kan overstyres
   * via extras). Speiler matchplayFd-mønsteret.
   */
  function fourballFd(opts: {
    sides?: Array<{ userId: string; side: number }>;
    allowancePct?: number | string | null;
    extras?: Record<string, string>;
  }): FormData {
    const { sides = [], allowancePct = 85, extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Fourball Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'fourball_matchplay',
    };
    if (allowancePct !== null) {
      base['fourball_allowance_pct'] = String(allowancePct);
    }
    sides.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.side);
      base[`player_${i}_flight`] = String(p.side);
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 4 spillere 2v2 → ok, mode_config med allowance_pct', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('fourball_matchplay');
    expect(result.mode_config).toEqual({
      kind: 'fourball_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 85,
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ]);
  });

  it('publish med 3 spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 5 spillere → too_many_players_for_mode', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
          { userId: 'e', side: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('publish med 4 spillere 3-1 → team_balance', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 1 },
          { userId: 'd', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('publish med 4 spillere alle på side 1 → team_balance', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 1 },
          { userId: 'd', side: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('publish med ugyldig side (3) → bad_team', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 3 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_team');
  });

  it('publish med duplikat-spiller → duplicate_player', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'dup', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'dup', side: 2 },
          { userId: 'd', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('publish med allowance 0 (brutto) → ok', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: 0,
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'fourball_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(0);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish med allowance 100 → ok', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: 100,
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'fourball_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(100);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish med allowance 101 → bad_allowance', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: 101,
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish med negativ allowance → bad_allowance', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: -5,
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish med tom allowance-string → bad_allowance', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: '',
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('draft tolererer 2 spillere (ufullstendig fourball-oppsett)', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 2 },
        ],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(2);
    if (result.mode_config.kind === 'fourball_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(85);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('draft tolererer tom allowance (defaulter til NGF-standarden 90, #2997)', () => {
    const result = buildGameInsertPayload(
      fourballFd({
        sides: [{ userId: 'a', side: 1 }],
        allowancePct: '',
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'fourball_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(90);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(
      fourballFd({ sides: [] }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(0);
  });
});

describe('buildGameInsertPayload — foursomes_matchplay (issue #218)', () => {
  /**
   * Helper for foursomes-payloads. Speiler fourballFd-mønsteret. Default
   * allowance 50 (WHS-standard for foursomes), kan overstyres via opts.
   */
  function foursomesFd(opts: {
    sides?: Array<{ userId: string; side: number }>;
    allowancePct?: number | string | null;
    extras?: Record<string, string>;
  }): FormData {
    const { sides = [], allowancePct = 50, extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Foursomes Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'foursomes_matchplay',
    };
    if (allowancePct !== null) {
      base['foursomes_allowance_pct'] = String(allowancePct);
    }
    sides.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.side);
      base[`player_${i}_flight`] = String(p.side);
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 4 spillere 2v2 → ok, mode_config med allowance_pct', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('foursomes_matchplay');
    expect(result.mode_config).toEqual({
      kind: 'foursomes_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 50,
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ]);
  });

  it('publish med 3 spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 5 spillere → too_many_players_for_mode', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
          { userId: 'e', side: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('publish med 4 spillere 3-1 → team_balance', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 1 },
          { userId: 'd', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('publish med ugyldig side (3) → bad_team', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 3 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_team');
  });

  it('publish med duplikat-spiller → duplicate_player', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'dup', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'dup', side: 2 },
          { userId: 'd', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('publish med allowance 0 (brutto) → ok', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: 0,
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'foursomes_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(0);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish med allowance 100 → ok', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: 100,
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'foursomes_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(100);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish med allowance 101 → bad_allowance', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: 101,
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish med tom allowance-string → bad_allowance', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: '',
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('draft tolererer 2 spillere (ufullstendig foursomes-oppsett)', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 2 },
        ],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(2);
    if (result.mode_config.kind === 'foursomes_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(50);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('draft tolererer tom allowance (defaulter til 50 WHS)', () => {
    const result = buildGameInsertPayload(
      foursomesFd({
        sides: [{ userId: 'a', side: 1 }],
        allowancePct: '',
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'foursomes_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(50);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(
      foursomesFd({ sides: [] }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(0);
  });
});

describe('buildGameInsertPayload — chapman_matchplay (issue #290)', () => {
  /**
   * Helper for chapman-payloads. Speiler foursomesFd. Chapman deler 2v2-
   * validator-logikken med foursomes — vi tester KUN det Chapman-spesifikke:
   * config-kind, allowance-feltet `chapman_allowance_pct` og default 100 (vs
   * foursomes' 50). Full 2v2-feilkode-matrise dekkes av foursomes-blokken.
   */
  function chapmanFd(opts: {
    sides?: Array<{ userId: string; side: number }>;
    allowancePct?: number | string | null;
    extras?: Record<string, string>;
  }): FormData {
    const { sides = [], allowancePct, extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Chapman Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'chapman_matchplay',
    };
    if (allowancePct !== null && allowancePct !== undefined) {
      base['chapman_allowance_pct'] = String(allowancePct);
    }
    sides.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.side);
      base[`player_${i}_flight`] = String(p.side);
    });
    return fd({ ...base, ...extras });
  }

  const full2v2 = [
    { userId: 'a', side: 1 },
    { userId: 'b', side: 1 },
    { userId: 'c', side: 2 },
    { userId: 'd', side: 2 },
  ];

  it('publish 4 spillere 2v2 → ok, mode_config kind=chapman_matchplay, allowance 100', () => {
    const result = buildGameInsertPayload(
      chapmanFd({ sides: full2v2, allowancePct: 100 }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('chapman_matchplay');
    expect(result.mode_config).toEqual({
      kind: 'chapman_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 100,
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ]);
  });

  it('publish allowance 0 (brutto) → ok', () => {
    const result = buildGameInsertPayload(
      chapmanFd({ sides: full2v2, allowancePct: 0 }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'chapman_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(0);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish allowance 101 → bad_allowance', () => {
    const result = buildGameInsertPayload(
      chapmanFd({ sides: full2v2, allowancePct: 101 }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish 3-1-fordeling → team_balance', () => {
    const result = buildGameInsertPayload(
      chapmanFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 1 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: 100,
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('draft tom allowance defaulter til 100 (WHS Chapman matchplay-standard)', () => {
    const result = buildGameInsertPayload(
      chapmanFd({ sides: [{ userId: 'a', side: 1 }], allowancePct: '' }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'chapman_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(100);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });
});

describe('buildGameInsertPayload — wolf (issue #274)', () => {
  /**
   * Helper for wolf-payloads. Bygger en form med game_mode=wolf og 4 spillere
   * med team_number 1-4 (rotation-slots). Default scoring='net' — overstyres
   * via opts.scoring når brukt eksplisitt.
   */
  function wolfFd(opts: {
    slots?: Array<{ userId: string; slot: number }>;
    scoring?: 'gross' | 'net' | '';
    extras?: Record<string, string>;
  }): FormData {
    const { slots = [], scoring = 'net', extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Torsdags-wolf',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'wolf',
    };
    if (scoring !== '') {
      base['wolf_scoring'] = scoring;
    }
    slots.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.slot);
      base[`player_${i}_flight`] = String(p.slot);
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 4 spillere unike slot 1-4 → ok, mode_config med wolf_scoring=net', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
          { userId: 'c', slot: 3 },
          { userId: 'd', slot: 4 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('wolf');
    expect(result.mode_config).toEqual({
      kind: 'wolf',
      team_size: 1,
      teams_count: 4,
      wolf_scoring: 'net',
    });
    // #969: rotation slot is drawn at start, so publish emits null team/flight.
    expect(result.players).toEqual([
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
      { user_id: 'd', team_number: null, flight_number: null },
    ]);
  });

  it('publish med wolf_scoring=gross → mode_config har gross', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
          { userId: 'c', slot: 3 },
          { userId: 'd', slot: 4 },
        ],
        scoring: 'gross',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'wolf') {
      expect(result.mode_config.wolf_scoring).toBe('gross');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('manglende wolf_scoring-felt defaulter til net', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
          { userId: 'c', slot: 3 },
          { userId: 'd', slot: 4 },
        ],
        scoring: '',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'wolf') {
      expect(result.mode_config.wolf_scoring).toBe('net');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('ugyldig wolf_scoring-verdi defaulter til net', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
          { userId: 'c', slot: 3 },
          { userId: 'd', slot: 4 },
        ],
        // @ts-expect-error — tester defensiv fallback ved ugyldig verdi
        scoring: 'stableford',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'wolf') {
      expect(result.mode_config.wolf_scoring).toBe('net');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish med 3 spillere unike slot 1-3 → ok, teams_count=3 (#465)', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
          { userId: 'c', slot: 3 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual({
      kind: 'wolf',
      team_size: 1,
      teams_count: 3,
      wolf_scoring: 'net',
    });
    expect(result.players).toHaveLength(3);
  });

  it('publish med 5 spillere unike slot 1-5 → ok, teams_count=5 (#465)', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
          { userId: 'c', slot: 3 },
          { userId: 'd', slot: 4 },
          { userId: 'e', slot: 5 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual({
      kind: 'wolf',
      team_size: 1,
      teams_count: 5,
      wolf_scoring: 'net',
    });
    expect(result.players).toHaveLength(5);
  });

  it('#969: 5-spiller wolf publish → alle rader har team/flight null (slot trekkes ved start)', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
          { userId: 'c', slot: 3 },
          { userId: 'd', slot: 4 },
          { userId: 'e', slot: 5 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
      { user_id: 'd', team_number: null, flight_number: null },
      { user_id: 'e', team_number: null, flight_number: null },
    ]);
  });

  it('publish med 2 spillere → min_players_for_mode (#465)', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 6 spillere → too_many_players_for_mode (#465)', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
          { userId: 'c', slot: 3 },
          { userId: 'd', slot: 4 },
          { userId: 'e', slot: 5 },
          { userId: 'f', slot: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('#969: open-signup (manual_approval) publish med bare 1 spiller → ok (ingen bad_team)', () => {
    // Kjernen i #969: før kunne ikke et åpent-påmeldings Wolf-spill publiseres
    // med bare arrangøren. effectiveMode blir 'draft' for self-signup, så
    // 3-5-grensa hoppes over og rotasjonen trekkes ved start.
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [{ userId: 'a', slot: 1 }],
        extras: { registration_mode: 'manual_approval' },
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([
      { user_id: 'a', team_number: null, flight_number: null },
    ]);
  });

  it('#969: open-signup (open) publish med 0 spillere → ok', () => {
    const result = buildGameInsertPayload(
      wolfFd({ slots: [], extras: { registration_mode: 'open' } }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(0);
  });

  it('publish med duplikat user_id → duplicate_player', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'a', slot: 2 },
          { userId: 'c', slot: 3 },
          { userId: 'd', slot: 4 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('draft tolererer partial state (2 spillere)', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
        ],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(2);
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(wolfFd({ slots: [] }), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(0);
  });

  it('#969: team_number og flight_number er begge null ved publish (begge null = DB-CHECK ok)', () => {
    const result = buildGameInsertPayload(
      wolfFd({
        slots: [
          { userId: 'a', slot: 3 },
          { userId: 'b', slot: 1 },
          { userId: 'c', slot: 4 },
          { userId: 'd', slot: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    for (const p of result.players) {
      expect(p.team_number).toBeNull();
      expect(p.flight_number).toBeNull();
    }
  });
});

describe('buildGameInsertPayload — nassau (issue #276)', () => {
  /**
   * Helper for nassau-payloads. Bygger en form med game_mode=nassau og N
   * solo-spillere (team/flight null). Default scoring='net'; overstyres via
   * opts.scoring ved bevisst utenfor-default-test.
   */
  function nassauFd(opts: {
    userIds?: string[];
    scoring?: 'gross' | 'net' | '';
    extras?: Record<string, string>;
  }): FormData {
    const { userIds = [], scoring = 'net', extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Søndags-nassau',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'nassau',
    };
    if (scoring !== '') {
      base['nassau_scoring'] = scoring;
    }
    userIds.forEach((uid, i) => {
      base[`player_${i}_id`] = uid;
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 2 spillere (min) → ok, mode_config med nassau_scoring=net', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: ['a', 'b'] }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('nassau');
    expect(result.mode_config).toEqual({
      kind: 'nassau',
      team_size: 1,
      nassau_scoring: 'net',
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
    ]);
  });

  it('publish med 4 spillere (max) → ok', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: ['a', 'b', 'c', 'd'] }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(4);
  });

  it('publish med nassau_scoring=gross → mode_config har gross', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: ['a', 'b'], scoring: 'gross' }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'nassau') {
      expect(result.mode_config.nassau_scoring).toBe('gross');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('manglende nassau_scoring-felt defaulter til net', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: ['a', 'b'], scoring: '' }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'nassau') {
      expect(result.mode_config.nassau_scoring).toBe('net');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('ugyldig nassau_scoring-verdi defaulter til net', () => {
    const result = buildGameInsertPayload(
      nassauFd({
        userIds: ['a', 'b'],
        // @ts-expect-error — tester defensiv fallback ved ugyldig verdi
        scoring: 'stableford',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'nassau') {
      expect(result.mode_config.nassau_scoring).toBe('net');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish med 1 spiller → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: ['a'] }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 0 spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: [] }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 5 spillere → ok (over gammel 4-grense, #460)', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: ['a', 'b', 'c', 'd', 'e'] }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(5);
  });

  it('publish med 16 spillere → ok (#460)', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: Array.from({ length: 16 }, (_, i) => `u${i}`) }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(16);
  });

  it('publish med 17 spillere → too_many_players_for_mode (#460)', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: Array.from({ length: 17 }, (_, i) => `u${i}`) }),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('publish med duplikat user_id → duplicate_player', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: ['a', 'a'] }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(nassauFd({ userIds: [] }), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(0);
  });

  it('draft tolererer 1 spiller (under min)', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: ['a'] }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(1);
  });

  it('team_number og flight_number er null for alle spillere (solo, DB-CHECK)', () => {
    const result = buildGameInsertPayload(
      nassauFd({ userIds: ['a', 'b', 'c'] }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    for (const p of result.players) {
      expect(p.team_number).toBeNull();
      expect(p.flight_number).toBeNull();
    }
  });
});

describe('buildGameInsertPayload — skins (issue #275)', () => {
  /**
   * Helper for skins-payloads. Bygger en form med game_mode=skins og N
   * solo-spillere (team/flight null — ingen team_number). Default
   * scoring='net'; overstyres via opts.scoring ved bevisst utenfor-default-test.
   */
  function skinsFd(opts: {
    userIds?: string[];
    scoring?: 'gross' | 'net' | '';
    extras?: Record<string, string>;
  }): FormData {
    const { userIds = [], scoring = 'net', extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Søndags-skins',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'skins',
    };
    if (scoring !== '') {
      base['skins_scoring'] = scoring;
    }
    userIds.forEach((uid, i) => {
      base[`player_${i}_id`] = uid;
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 2 spillere (min) → ok, mode_config med skins_scoring=net', () => {
    const result = buildGameInsertPayload(
      skinsFd({ userIds: ['a', 'b'] }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('skins');
    expect(result.mode_config).toEqual({
      kind: 'skins',
      team_size: 1,
      skins_scoring: 'net',
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
    ]);
  });

  it('publish med 4 spillere (max) → ok', () => {
    const result = buildGameInsertPayload(
      skinsFd({ userIds: ['a', 'b', 'c', 'd'] }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(4);
  });

  it('publish med skins_scoring=gross → mode_config har gross', () => {
    const result = buildGameInsertPayload(
      skinsFd({ userIds: ['a', 'b'], scoring: 'gross' }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'skins') {
      expect(result.mode_config.skins_scoring).toBe('gross');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('manglende skins_scoring-felt defaulter til net', () => {
    const result = buildGameInsertPayload(
      skinsFd({ userIds: ['a', 'b'], scoring: '' }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'skins') {
      expect(result.mode_config.skins_scoring).toBe('net');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('ugyldig skins_scoring-verdi defaulter til net', () => {
    const result = buildGameInsertPayload(
      skinsFd({
        userIds: ['a', 'b'],
        // @ts-expect-error — tester defensiv fallback ved ugyldig verdi
        scoring: 'stableford',
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'skins') {
      expect(result.mode_config.skins_scoring).toBe('net');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish med 1 spiller → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      skinsFd({ userIds: ['a'] }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 5 spillere → ok (over gammel 4-grense, #460)', () => {
    const result = buildGameInsertPayload(
      skinsFd({ userIds: ['a', 'b', 'c', 'd', 'e'] }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(5);
  });

  it('publish med 16 spillere → ok (#460)', () => {
    const result = buildGameInsertPayload(
      skinsFd({ userIds: Array.from({ length: 16 }, (_, i) => `u${i}`) }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(16);
  });

  it('publish med 17 spillere → too_many_players_for_mode (#460)', () => {
    const result = buildGameInsertPayload(
      skinsFd({ userIds: Array.from({ length: 17 }, (_, i) => `u${i}`) }),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('publish med duplikat user_id → duplicate_player', () => {
    const result = buildGameInsertPayload(
      skinsFd({ userIds: ['a', 'a'] }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(skinsFd({ userIds: [] }), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(0);
  });

  it('team_number og flight_number er null for alle spillere (solo, DB-CHECK)', () => {
    const result = buildGameInsertPayload(
      skinsFd({ userIds: ['a', 'b', 'c'] }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    for (const p of result.players) {
      expect(p.team_number).toBeNull();
      expect(p.flight_number).toBeNull();
    }
  });
});

describe('buildGameInsertPayload — nines (issue #278)', () => {
  /**
   * Helper for Nines / Split Sixes-payloads. Individuell modus, NØYAKTIG 3
   * spillere ved publish, ingen lag/flight-tilordning. Speiler bbbFd-mønsteret.
   * Disse testene fanger spesielt parseGameMode-whitelisten: uten 'nines' der
   * ville game_mode bli null og payloaden feile med mode_required før validatoren.
   */
  function ninesFd(
    extras: Record<string, string> = {},
    playerIds: string[] = ['u1', 'u2', 'u3'],
  ): FormData {
    const base: Record<string, string> = {
      name: 'Nines-runde',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'nines',
    };
    playerIds.forEach((id, i) => {
      base[`player_${i}_id`] = id;
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 3 spillere → ok, mode_config med defaults (nines, net)', () => {
    const result = buildGameInsertPayload(ninesFd(), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('nines');
    expect(result.mode_config).toEqual({
      kind: 'nines',
      team_size: 1,
      nines_variant: 'nines',
      nines_scoring: 'net',
    });
    expect(result.players).toEqual([
      { user_id: 'u1', team_number: null, flight_number: null },
      { user_id: 'u2', team_number: null, flight_number: null },
      { user_id: 'u3', team_number: null, flight_number: null },
    ]);
  });

  it('publish med 2 spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      ninesFd({}, ['u1', 'u2']),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 4 spillere → too_many_players_for_mode', () => {
    const result = buildGameInsertPayload(
      ninesFd({}, ['u1', 'u2', 'u3', 'u4']),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('rejecter duplikat spiller', () => {
    const result = buildGameInsertPayload(
      ninesFd({}, ['u1', 'u1', 'u3']),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('nines_variant=split_sixes + nines_scoring=gross → mode_config reflekterer begge', () => {
    const result = buildGameInsertPayload(
      ninesFd({ nines_variant: 'split_sixes', nines_scoring: 'gross' }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual({
      kind: 'nines',
      team_size: 1,
      nines_variant: 'split_sixes',
      nines_scoring: 'gross',
    });
  });

  it('draft med 1 spiller → ok (ingen spiller-antall-feil i draft)', () => {
    const result = buildGameInsertPayload(ninesFd({}, ['u1']), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(1);
  });
});

describe('buildGameInsertPayload — round_robin (issue #280)', () => {
  /**
   * Helper for round_robin-payloads. Bygger en form med game_mode=round_robin
   * og 4 spillere med team_number 1-4 (rotation-slots). Default allowance 85
   * (WHS-standard for matchplay). Speiler wolfFd-mønsteret.
   */
  function roundRobinFd(opts: {
    slots?: Array<{ userId: string; slot: number }>;
    allowancePct?: number | string | null;
    extras?: Record<string, string>;
  }): FormData {
    const { slots = [], allowancePct = 85, extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Round Robin Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'round_robin',
    };
    if (allowancePct !== null) {
      base['round_robin_allowance_pct'] = String(allowancePct);
    }
    slots.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.slot);
      base[`player_${i}_flight`] = String(p.slot);
    });
    return fd({ ...base, ...extras });
  }

  const fourSlots = [
    { userId: 'a', slot: 1 },
    { userId: 'b', slot: 2 },
    { userId: 'c', slot: 3 },
    { userId: 'd', slot: 4 },
  ];

  it('publish med 4 spillere unike slot 1-4 og allowance 85 → ok, mode_config korrekt', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({ slots: fourSlots }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('round_robin');
    expect(result.mode_config).toEqual({
      kind: 'round_robin',
      team_size: 1,
      teams_count: 4,
      allowance_pct: 85,
    });
    // #969: rotation slot is drawn at start, so publish emits null team/flight.
    expect(result.players).toEqual([
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
      { user_id: 'd', team_number: null, flight_number: null },
    ]);
  });

  it('publish med 3 spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
          { userId: 'c', slot: 3 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 5 spillere → too_many_players_for_mode', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
          { userId: 'c', slot: 3 },
          { userId: 'd', slot: 4 },
          { userId: 'e', slot: 4 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('#969: open-signup (manual_approval) publish med 2 spillere → ok (rotasjon trekkes ved start)', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
        ],
        extras: { registration_mode: 'manual_approval' },
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
    ]);
  });

  it('publish med bad allowance (101) → bad_allowance', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({ slots: fourSlots, allowancePct: 101 }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish med negativ allowance → bad_allowance', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({ slots: fourSlots, allowancePct: -1 }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish med tom allowance-string → bad_allowance', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({ slots: fourSlots, allowancePct: '' }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish med allowance 0 (brutto) → ok', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({ slots: fourSlots, allowancePct: 0 }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'round_robin') {
      expect(result.mode_config.allowance_pct).toBe(0);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish med allowance 100 → ok', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({ slots: fourSlots, allowancePct: 100 }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'round_robin') {
      expect(result.mode_config.allowance_pct).toBe(100);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('draft tolererer 2 spillere (ufullstendig round_robin-oppsett)', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({
        slots: [
          { userId: 'a', slot: 1 },
          { userId: 'b', slot: 2 },
        ],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(2);
    if (result.mode_config.kind === 'round_robin') {
      expect(result.mode_config.allowance_pct).toBe(85);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('draft tolererer tom allowance (defaulter til 90 som four-ball, #2997)', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({
        slots: [{ userId: 'a', slot: 1 }],
        allowancePct: '',
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'round_robin') {
      expect(result.mode_config.allowance_pct).toBe(90);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({ slots: [] }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(0);
  });

  it('duplikat spiller → duplicate_player', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({
        slots: [
          { userId: 'dup', slot: 1 },
          { userId: 'dup', slot: 2 },
          { userId: 'c', slot: 3 },
          { userId: 'd', slot: 4 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('#969: team_number og flight_number begge null ved publish (begge null = DB-CHECK ok)', () => {
    const result = buildGameInsertPayload(
      roundRobinFd({ slots: fourSlots }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    for (const p of result.players) {
      expect(p.team_number).toBeNull();
      expect(p.flight_number).toBeNull();
    }
  });
});

describe('buildGameInsertPayload — acey_deucey (#279)', () => {
  function aceyFd(opts: {
    userIds?: string[];
    scoring?: string;
    extras?: Record<string, string>;
  }): FormData {
    const { userIds = [], scoring = 'net', extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Kompis-runde Acey',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'acey_deucey',
    };
    if (scoring !== '') {
      base['acey_deucey_scoring'] = scoring;
    }
    userIds.forEach((uid, i) => {
      base[`player_${i}_id`] = uid;
    });
    return fd({ ...base, ...extras });
  }

  it('publish med 4 spillere (eksakt krav) → ok, mode_config med acey_deucey_scoring=net', () => {
    const result = buildGameInsertPayload(
      aceyFd({ userIds: ['a', 'b', 'c', 'd'] }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('acey_deucey');
    expect(result.mode_config).toEqual({
      kind: 'acey_deucey',
      team_size: 1,
      acey_deucey_scoring: 'net',
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
      { user_id: 'd', team_number: null, flight_number: null },
    ]);
  });

  it('publish med acey_deucey_scoring=gross → mode_config har gross', () => {
    const result = buildGameInsertPayload(
      aceyFd({ userIds: ['a', 'b', 'c', 'd'], scoring: 'gross' }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'acey_deucey') {
      expect(result.mode_config.acey_deucey_scoring).toBe('gross');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('manglende acey_deucey_scoring-felt defaulter til net', () => {
    const result = buildGameInsertPayload(
      aceyFd({ userIds: ['a', 'b', 'c', 'd'], scoring: '' }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'acey_deucey') {
      expect(result.mode_config.acey_deucey_scoring).toBe('net');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish med 3 spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      aceyFd({ userIds: ['a', 'b', 'c'] }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish med 5 spillere → too_many_players_for_mode', () => {
    const result = buildGameInsertPayload(
      aceyFd({ userIds: ['a', 'b', 'c', 'd', 'e'] }),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(aceyFd({ userIds: [] }), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(0);
  });

  it('publish med duplikat user_id → duplicate_player', () => {
    const result = buildGameInsertPayload(
      aceyFd({ userIds: ['a', 'a', 'b', 'c'] }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('team_number og flight_number er null for alle spillere (solo, DB-CHECK)', () => {
    const result = buildGameInsertPayload(
      aceyFd({ userIds: ['a', 'b', 'c', 'd'] }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    for (const p of result.players) {
      expect(p.team_number).toBeNull();
      expect(p.flight_number).toBeNull();
    }
  });
});

describe('buildGameInsertPayload — shamble (issue #285)', () => {
  /**
   * Helper for Shamble-payloads. game_mode=shamble + lag-størrelse + variant/
   * count/scoring + flat spillerliste med team_number (flight = team).
   */
  function shambleFd(opts: {
    teamSize?: '3' | '4';
    variant?: 'shamble' | 'champagne';
    count?: '1' | '2' | '3';
    scoring?: 'gross' | 'net';
    players?: Array<{ userId: string; team: number }>;
    extras?: Record<string, string>;
  }): FormData {
    const {
      teamSize = '4',
      variant = 'shamble',
      count,
      scoring = 'net',
      players = [],
      extras = {},
    } = opts;
    const base: Record<string, string> = {
      name: 'Klubbcup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'shamble',
      shamble_team_size: teamSize,
      shamble_variant: variant,
      shamble_scoring: scoring,
    };
    if (count !== undefined) base.shamble_count = count;
    players.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.team);
    });
    return fd({ ...base, ...extras });
  }

  it('publish: 2 lag à 4, Shamble-preset → count låst til 2', () => {
    const result = buildGameInsertPayload(
      shambleFd({
        teamSize: '4',
        variant: 'shamble',
        count: '3', // skal ignoreres av preset
        scoring: 'net',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
          { userId: 'd', team: 1 },
          { userId: 'e', team: 2 },
          { userId: 'f', team: 2 },
          { userId: 'g', team: 2 },
          { userId: 'h', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('shamble');
    expect(result.mode_config).toEqual({
      kind: 'shamble',
      team_size: 4,
      teams_count: 2,
      shamble_variant: 'shamble',
      shamble_count: 2,
      shamble_scoring: 'net',
    });
    expect(result.players).toHaveLength(8);
  });

  it('publish: Champagne lag à 3, count=1, brutto → ok', () => {
    const result = buildGameInsertPayload(
      shambleFd({
        teamSize: '3',
        variant: 'champagne',
        count: '1',
        scoring: 'gross',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual({
      kind: 'shamble',
      team_size: 3,
      teams_count: 1,
      shamble_variant: 'champagne',
      shamble_count: 1,
      shamble_scoring: 'gross',
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 1, flight_number: 1 },
    ]);
  });

  it('publish: Champagne uten count → default 2', () => {
    const result = buildGameInsertPayload(
      shambleFd({
        teamSize: '4',
        variant: 'champagne',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
          { userId: 'd', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toMatchObject({ shamble_count: 2 });
  });

  it('publish: ubalansert lag (2 av 4) → team_balance', () => {
    // #2569: et lag på 3 i shamble à 4 er lov nå; et lag på 2 er det ikke.
    const result = buildGameInsertPayload(
      shambleFd({
        teamSize: '4',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'd', team: 2 },
          { userId: 'e', team: 2 },
          { userId: 'f', team: 2 },
          { userId: 'g', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('publish uten shamble_team_size → unsupported_mode_size_combo', () => {
    const result = buildGameInsertPayload(
      shambleFd({
        teamSize: '' as unknown as '3',
        players: [{ userId: 'a', team: 1 }],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('unsupported_mode_size_combo');
  });

  it('duplikat spiller → duplicate_player', () => {
    const result = buildGameInsertPayload(
      shambleFd({
        teamSize: '3',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'a', team: 1 },
          { userId: 'c', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('draft med 2 spillere → ok (ingen lag-balanse-krav i draft)', () => {
    const result = buildGameInsertPayload(
      shambleFd({
        teamSize: '4',
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
        ],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(2);
  });
});

describe('buildGameInsertPayload — patsome (issue #286)', () => {
  /**
   * Helper for patsome-payloads. Bygger en form med game_mode=patsome
   * og spillere fordelt i lag à 2. flight settes til samme verdi som team
   * i validatoren — vi trenger ikke sende player_${i}_flight i form-en.
   */
  function patsomeFd(opts: {
    players?: Array<{ userId: string; team: number }>;
    extras?: Record<string, string>;
  }): FormData {
    const { players = [], extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Patsome Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'patsome',
    };
    players.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.team);
    });
    return fd({ ...base, ...extras });
  }

  it('happy path: 4 spillere i 2 lag à 2, flight === team → ok, mode_config korrekt', () => {
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 2 },
          { userId: 'd', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('patsome');
    expect(result.mode_config).toEqual({
      kind: 'patsome',
      team_size: 2,
      teams_count: 2,
      patsome_scoring: 'net',
    });
    // flight_number = team_number (DB-CHECK game_players_team_flight_consistency)
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ]);
  });

  it('6 spillere i 3 lag à 2 → ok, teams_count === 3', () => {
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 2 },
          { userId: 'd', team: 2 },
          { userId: 'e', team: 3 },
          { userId: 'f', team: 3 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'patsome') {
      expect(result.mode_config.teams_count).toBe(3);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('< 4 spillere ved publish → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('0 spillere ved publish → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      patsomeFd({ players: [] }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('4 spillere men ubalanserte lag (3+1) → team_balance', () => {
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 1 },
          { userId: 'd', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('lag med kun 1 spiller (4 totalt: 1+1+1+1) → team_balance', () => {
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 2 },
          { userId: 'c', team: 3 },
          { userId: 'd', team: 4 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('duplikat spiller → duplicate_player', () => {
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'dup', team: 1 },
          { userId: 'dup', team: 2 },
          { userId: 'c', team: 2 },
          { userId: 'd', team: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('patsome_scoring=gross → mode_config reflekterer gross', () => {
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 2 },
          { userId: 'd', team: 2 },
        ],
        extras: { patsome_scoring: 'gross' },
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'patsome') {
      expect(result.mode_config.patsome_scoring).toBe('gross');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('patsome_scoring=net → mode_config reflekterer net', () => {
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 2 },
          { userId: 'd', team: 2 },
        ],
        extras: { patsome_scoring: 'net' },
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'patsome') {
      expect(result.mode_config.patsome_scoring).toBe('net');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('manglende patsome_scoring defaulter til net', () => {
    // Tom / manglende felt → defensiv default 'net' (speiler Wolf/Skins/Nines)
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 2 },
          { userId: 'd', team: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'patsome') {
      expect(result.mode_config.patsome_scoring).toBe('net');
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('draft tolererer < 4 spillere (partial state)', () => {
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
        ],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(2);
    expect(result.mode_config).toEqual({
      kind: 'patsome',
      team_size: 2,
      teams_count: 1,
      patsome_scoring: 'net',
    });
  });

  it('draft tolererer 0 spillere', () => {
    const result = buildGameInsertPayload(
      patsomeFd({ players: [] }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([]);
  });

  it('flight_number = team_number for patsome-spillere (DB-CHECK consistency)', () => {
    const result = buildGameInsertPayload(
      patsomeFd({
        players: [
          { userId: 'a', team: 1 },
          { userId: 'b', team: 1 },
          { userId: 'c', team: 5 },
          { userId: 'd', team: 5 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players[0]).toMatchObject({ team_number: 1, flight_number: 1 });
    expect(result.players[2]).toMatchObject({ team_number: 5, flight_number: 5 });
  });
});

describe('buildGameInsertPayload — gruesome_matchplay (issue #291)', () => {
  /**
   * Helper for gruesome-payloads. Speiler chapmanFd — Gruesome deler 2v2-
   * validator-logikken med foursomes og chapman. Vi tester KUN det Gruesome-
   * spesifikke: config-kind, allowance-feltet `gruesome_allowance_pct` og
   * default 50 (WHS foursomes-standard, IKKE 100 som chapman).
   * Full 2v2-feilkode-matrise dekkes av foursomes-blokken.
   */
  function gruesomeFd(opts: {
    sides?: Array<{ userId: string; side: number }>;
    allowancePct?: number | string | null;
    extras?: Record<string, string>;
  }): FormData {
    const { sides = [], allowancePct, extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Gruesome Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'gruesome_matchplay',
    };
    if (allowancePct !== null && allowancePct !== undefined) {
      base['gruesome_allowance_pct'] = String(allowancePct);
    }
    sides.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.side);
      base[`player_${i}_flight`] = String(p.side);
    });
    return fd({ ...base, ...extras });
  }

  const full2v2 = [
    { userId: 'a', side: 1 },
    { userId: 'b', side: 1 },
    { userId: 'c', side: 2 },
    { userId: 'd', side: 2 },
  ];

  it('publish 4 spillere 2v2 → ok, mode_config kind=gruesome_matchplay, allowance 50', () => {
    const result = buildGameInsertPayload(
      gruesomeFd({ sides: full2v2, allowancePct: 50 }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('gruesome_matchplay');
    expect(result.mode_config).toEqual({
      kind: 'gruesome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 50,
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ]);
  });

  it('publish allowance 0 (brutto) → ok', () => {
    const result = buildGameInsertPayload(
      gruesomeFd({ sides: full2v2, allowancePct: 0 }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'gruesome_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(0);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish allowance 101 → bad_allowance', () => {
    const result = buildGameInsertPayload(
      gruesomeFd({ sides: full2v2, allowancePct: 101 }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish 3-1-fordeling → team_balance', () => {
    const result = buildGameInsertPayload(
      gruesomeFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 1 },
          { userId: 'd', side: 2 },
        ],
        allowancePct: 50,
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('publish 3 spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      gruesomeFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
        ],
        allowancePct: 50,
      }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('draft tom allowance defaulter til 50 (WHS foursomes-standard)', () => {
    const result = buildGameInsertPayload(
      gruesomeFd({ sides: [{ userId: 'a', side: 1 }], allowancePct: '' }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'gruesome_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(50);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });
});

describe('buildGameInsertPayload — greensome_matchplay (issue #289)', () => {
  /**
   * Karakteriserings-tester for greensome (#813 — lukker dekningshullet:
   * `validateGreensomeMatchplay` hadde NULL coverage før dette). Greensome
   * deler 2v2-validator-logikken med foursomes/chapman/gruesome — eneste
   * forskjell er allowance-feltet `greensome_allowance_pct` og default 100
   * (WHS-standard, SAMME som fourball/chapman, IKKE 50 som foursomes/gruesome).
   *
   * Helper speiler foursomesFd-mønsteret, men default allowance 100.
   */
  function greensomeFd(opts: {
    sides?: Array<{ userId: string; side: number }>;
    allowancePct?: number | string | null;
    extras?: Record<string, string>;
  }): FormData {
    const { sides = [], allowancePct = 100, extras = {} } = opts;
    const base: Record<string, string> = {
      name: 'Greensome Cup',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: 'greensome_matchplay',
    };
    if (allowancePct !== null) {
      base['greensome_allowance_pct'] = String(allowancePct);
    }
    sides.forEach((p, i) => {
      base[`player_${i}_id`] = p.userId;
      base[`player_${i}_team`] = String(p.side);
      base[`player_${i}_flight`] = String(p.side);
    });
    return fd({ ...base, ...extras });
  }

  const full2v2 = [
    { userId: 'a', side: 1 },
    { userId: 'b', side: 1 },
    { userId: 'c', side: 2 },
    { userId: 'd', side: 2 },
  ];

  it('publish 4 spillere 2v2 → ok, mode_config kind=greensome_matchplay, allowance 100', () => {
    const result = buildGameInsertPayload(
      greensomeFd({ sides: full2v2 }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('greensome_matchplay');
    expect(result.mode_config).toEqual({
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 100,
    });
    expect(result.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ]);
  });

  it('publish 3 spillere → min_players_for_mode', () => {
    const result = buildGameInsertPayload(
      greensomeFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('min_players_for_mode');
  });

  it('publish 5 spillere → too_many_players_for_mode', () => {
    const result = buildGameInsertPayload(
      greensomeFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 2 },
          { userId: 'e', side: 1 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('too_many_players_for_mode');
  });

  it('publish 4 spillere 3-1 → team_balance', () => {
    const result = buildGameInsertPayload(
      greensomeFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 1 },
          { userId: 'd', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('publish ugyldig side (3) → bad_team', () => {
    const result = buildGameInsertPayload(
      greensomeFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'c', side: 2 },
          { userId: 'd', side: 3 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_team');
  });

  it('publish duplikat-spiller → duplicate_player', () => {
    const result = buildGameInsertPayload(
      greensomeFd({
        sides: [
          { userId: 'dup', side: 1 },
          { userId: 'b', side: 1 },
          { userId: 'dup', side: 2 },
          { userId: 'd', side: 2 },
        ],
      }),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('publish allowance 0 (brutto) → ok', () => {
    const result = buildGameInsertPayload(
      greensomeFd({ sides: full2v2, allowancePct: 0 }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'greensome_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(0);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('publish allowance 101 → bad_allowance', () => {
    const result = buildGameInsertPayload(
      greensomeFd({ sides: full2v2, allowancePct: 101 }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('publish tom allowance-string → bad_allowance', () => {
    const result = buildGameInsertPayload(
      greensomeFd({ sides: full2v2, allowancePct: '' }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('draft tom allowance defaulter til 100 (WHS greensome-standard)', () => {
    const result = buildGameInsertPayload(
      greensomeFd({ sides: [{ userId: 'a', side: 1 }], allowancePct: '' }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    if (result.mode_config.kind === 'greensome_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(100);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });

  it('draft tolererer 2 spillere (ufullstendig greensome-oppsett)', () => {
    const result = buildGameInsertPayload(
      greensomeFd({
        sides: [
          { userId: 'a', side: 1 },
          { userId: 'b', side: 2 },
        ],
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(2);
    if (result.mode_config.kind === 'greensome_matchplay') {
      expect(result.mode_config.allowance_pct).toBe(100);
    } else {
      throw new Error('unexpected mode_config kind');
    }
  });
});

// #2148: lag-formatene har et spillertak på 40 i stedet for fire lag. Hver
// validator leser én plass over taket, så spiller nummer 41 gir en feilkode i
// stedet for å forsvinne stille.
describe('buildGameInsertPayload — spillertak på 40 (#2148)', () => {
  function rosterFd(
    count: number,
    base: Record<string, string>,
    teamOf: (i: number) => number | null,
    flightOf: (i: number, team: number) => number | null = (_i, team) => team,
  ): FormData {
    const entries: Record<string, string> = {
      name: 'Klubbkveld',
      course_id: 'c1',
      tee_box_id: 't1',
      ...base,
    };
    for (let i = 0; i < count; i++) {
      entries[`player_${i}_id`] = `u${i}`;
      const team = teamOf(i);
      if (team !== null) {
        entries[`player_${i}_team`] = String(team);
        const flight = flightOf(i, team);
        if (flight !== null) entries[`player_${i}_flight`] = String(flight);
      }
    }
    return fd(entries);
  }

  const pairs = (i: number) => Math.floor(i / 2) + 1;
  const flightByPair = (_i: number, team: number) => Math.ceil(team / 2);

  describe('best ball', () => {
    const base = { game_mode: 'best_ball' };

    it('20 par med lag og flight opp til 20 → ok, alle 40 med', () => {
      const result = buildGameInsertPayload(rosterFd(40, base, pairs), 'publish');
      expect(result.errorCode).toBeUndefined();
      expect(result.players).toHaveLength(40);
      expect(result.players.at(-1)).toMatchObject({ team_number: 20, flight_number: 20 });
      expect(result.mode_config).toMatchObject({ kind: 'best_ball', teams_count: 20 });
    });

    it('12 spillere i seks par med flight 1, 1, 2, 2, 3, 3 → alle 12 med', () => {
      const result = buildGameInsertPayload(rosterFd(12, base, pairs, flightByPair), 'publish');
      expect(result.errorCode).toBeUndefined();
      expect(result.players).toHaveLength(12);
      expect(result.players.map((p) => p.flight_number)).toEqual([
        1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3,
      ]);
    });

    it('lag 21 → bad_team', () => {
      const result = buildGameInsertPayload(rosterFd(2, base, () => 21, () => 1), 'publish');
      expect(result.errorCode).toBe('bad_team');
    });

    it('flight 21 → bad_flight', () => {
      const result = buildGameInsertPayload(rosterFd(2, base, () => 1, () => 21), 'publish');
      expect(result.errorCode).toBe('bad_flight');
    });

    it('42 spillere → too_many_players_for_mode', () => {
      const result = buildGameInsertPayload(
        rosterFd(42, base, (i) => Math.min(pairs(i), 20)),
        'publish',
      );
      expect(result.errorCode).toBe('too_many_players_for_mode');
    });
  });

  describe('patsome', () => {
    const base = { game_mode: 'patsome' };

    it('40 spillere i 20 par → ok', () => {
      const result = buildGameInsertPayload(rosterFd(40, base, pairs), 'publish');
      expect(result.errorCode).toBeUndefined();
      expect(result.players).toHaveLength(40);
    });

    it('42 spillere → too_many_players_for_mode', () => {
      const result = buildGameInsertPayload(rosterFd(42, base, pairs), 'publish');
      expect(result.errorCode).toBe('too_many_players_for_mode');
    });
  });

  describe('par-stableford', () => {
    const base = { game_mode: 'stableford', stableford_team_size: '2' };

    it('40 spillere i 20 par → ok', () => {
      const result = buildGameInsertPayload(rosterFd(40, base, pairs), 'publish');
      expect(result.errorCode).toBeUndefined();
      expect(result.players).toHaveLength(40);
    });

    it('42 spillere → too_many_players_for_mode', () => {
      const result = buildGameInsertPayload(rosterFd(42, base, pairs), 'publish');
      expect(result.errorCode).toBe('too_many_players_for_mode');
    });
  });

  describe('texas scramble à 4', () => {
    const base = {
      game_mode: 'texas_scramble',
      texas_team_size: '4',
      texas_team_handicap_pct: '10',
    };
    const fours = (i: number) => Math.floor(i / 4) + 1;

    it('40 spillere i ti lag → ok, flight = lag', () => {
      const result = buildGameInsertPayload(rosterFd(40, base, fours, () => null), 'publish');
      expect(result.errorCode).toBeUndefined();
      expect(result.players).toHaveLength(40);
      expect(result.players.at(-1)).toMatchObject({ team_number: 10, flight_number: 10 });
    });

    it('44 spillere → too_many_players_for_mode', () => {
      const result = buildGameInsertPayload(rosterFd(44, base, fours, () => null), 'publish');
      expect(result.errorCode).toBe('too_many_players_for_mode');
    });
  });

  describe.each([
    ['solo-stableford', { game_mode: 'stableford' }],
    ['modifisert stableford', { game_mode: 'modified_stableford' }],
    ['slagspill', { game_mode: 'solo_strokeplay' }],
  ])('%s', (_label, base) => {
    it('9 spillere → alle 9 i payloaden', () => {
      const result = buildGameInsertPayload(rosterFd(9, base, () => null), 'publish');
      expect(result.errorCode).toBeUndefined();
      expect(result.players).toHaveLength(9);
    });

    it('40 spillere → alle 40 i payloaden', () => {
      const result = buildGameInsertPayload(rosterFd(40, base, () => null), 'publish');
      expect(result.errorCode).toBeUndefined();
      expect(result.players).toHaveLength(40);
    });

    it('41 spillere → too_many_players_for_mode', () => {
      const result = buildGameInsertPayload(rosterFd(41, base, () => null), 'publish');
      expect(result.errorCode).toBe('too_many_players_for_mode');
    });
  });
});

// #2210: players who signed up to a team game (or were picked in the wizard)
// without a team yet ride along as `unassigned_player_id`. The server keeps
// them on the roster with null team/flight instead of dropping them silently.
describe('buildGameInsertPayload — spillere uten lag (#2210)', () => {
  function bestBallWithTeamOne(overrides: Record<string, string> = {}): FormData {
    return fd({
      name: 'Åpen best ball',
      course_id: 'course-1',
      tee_box_id: 'tee-1',
      game_mode: 'best_ball',
      player_0_id: 'p1',
      player_0_team: '1',
      player_0_flight: '1',
      player_1_id: 'p2',
      player_1_team: '1',
      player_1_flight: '1',
      ...overrides,
    });
  }

  function withUnassigned(data: FormData, ids: string[]): FormData {
    for (const id of ids) data.append('unassigned_player_id', id);
    return data;
  }

  it('åpen påmelding: uten lag havner i players med null/null og teller ikke i teams_count', () => {
    const result = buildGameInsertPayload(
      withUnassigned(bestBallWithTeamOne({ registration_mode: 'open' }), [
        'p3',
        '',
        'p4',
        'p3',
      ]),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toEqual([
      { user_id: 'p1', team_number: 1, flight_number: 1 },
      { user_id: 'p2', team_number: 1, flight_number: 1 },
      { user_id: 'p3', team_number: null, flight_number: null },
      { user_id: 'p4', team_number: null, flight_number: null },
    ]);
    expect(result.mode_config).toEqual({
      kind: 'best_ball',
      team_size: 2,
      teams_count: 1,
    });
  });

  it('samme id i en lag-slot og som uten lag gir duplicate_player', () => {
    const result = buildGameInsertPayload(
      withUnassigned(bestBallWithTeamOne({ registration_mode: 'open' }), ['p2']),
      'publish',
    );
    expect(result.errorCode).toBe('duplicate_player');
  });

  it('publisering med bare invitasjon og minst én uten lag gir bad_team', () => {
    const result = buildGameInsertPayload(
      withUnassigned(bestBallWithTeamOne(), ['p3']),
      'publish',
    );
    expect(result.errorCode).toBe('bad_team');
  });

  it('utkast med bare invitasjon tar dem med', () => {
    const result = buildGameInsertPayload(
      withUnassigned(bestBallWithTeamOne(), ['p3']),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.players.map((p) => p.user_id)).toEqual(['p1', 'p2', 'p3']);
    expect(result.players[2]).toEqual({
      user_id: 'p3',
      team_number: null,
      flight_number: null,
    });
  });
});

// #2210: the general handicap percentage is hidden for formats that carry
// their own in mode_config, but the wizard still sent the last value (85 from
// best ball, 0 from «Brutto»). It was stored and deducted on top at start.
describe('buildGameInsertPayload — handicapprosenten følger formatet (#2210)', () => {
  function withPct(
    game_mode: string,
    pct: string,
    extra: Record<string, string> = {},
  ): FormData {
    return fd({
      name: 'Prosent',
      course_id: 'course-1',
      tee_box_id: 'tee-1',
      game_mode,
      hcp_allowance_pct: pct,
      ...extra,
    });
  }

  it.each([
    ['fourball_matchplay', '85'],
    ['fourball_matchplay', '0'],
    ['skins', '85'],
    ['skins', '0'],
    ['texas_scramble', '85'],
    ['texas_scramble', '0'],
  ])('%s med %s lagres som 100', (mode, pct) => {
    const result = buildGameInsertPayload(
      withPct(mode, pct, {
        texas_team_size: '4',
        texas_team_handicap_pct: '10',
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.hcp_allowance_pct).toBe(100);
  });

  it.each(['stableford', 'best_ball', 'singles_matchplay', 'solo_strokeplay'])(
    '%s beholder 85',
    (mode) => {
      const result = buildGameInsertPayload(withPct(mode, '85'), 'draft');
      expect(result.errorCode).toBeUndefined();
      expect(result.hcp_allowance_pct).toBe(85);
    },
  );

  it('skins med 150 ved publisering gir 100, ikke bad_allowance', () => {
    const result = buildGameInsertPayload(
      withPct('skins', '150', { registration_mode: 'open' }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.hcp_allowance_pct).toBe(100);
  });

  it('stableford med 150 ved publisering gir fortsatt bad_allowance', () => {
    const result = buildGameInsertPayload(
      withPct('stableford', '150', { registration_mode: 'open' }),
      'publish',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });
});

// #2570: shamble and champagne scramble take the general percentage when
// «Tellemåte» is Netto. Brutto plays on raw strokes, so the stored value is
// pinned to 100 and a stale number in the form never blocks a publish.
describe('buildGameInsertPayload — handicapprosent i shamble (#2570)', () => {
  function shamble(
    scoring: 'net' | 'gross',
    pct: string,
    extra: Record<string, string> = {},
  ): FormData {
    return fd({
      name: 'Shamble',
      course_id: 'course-1',
      tee_box_id: 'tee-1',
      game_mode: 'shamble',
      shamble_team_size: '4',
      shamble_scoring: scoring,
      hcp_allowance_pct: pct,
      registration_mode: 'open',
      ...extra,
    });
  }

  it('netto med 80 lagres som 80', () => {
    const result = buildGameInsertPayload(shamble('net', '80'), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.hcp_allowance_pct).toBe(80);
  });

  it('champagne netto med 80 lagres som 80', () => {
    const result = buildGameInsertPayload(
      shamble('net', '80', { shamble_variant: 'champagne', shamble_count: '1' }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.hcp_allowance_pct).toBe(80);
  });

  it('brutto med 80 i skjemaet lagres som 100', () => {
    const result = buildGameInsertPayload(shamble('gross', '80'), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.hcp_allowance_pct).toBe(100);
  });

  it('netto med 120 ved publisering gir bad_allowance', () => {
    const result = buildGameInsertPayload(shamble('net', '120'), 'publish');
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('brutto med 120 ved publisering gir 100, ikke bad_allowance', () => {
    const result = buildGameInsertPayload(shamble('gross', '120'), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.hcp_allowance_pct).toBe(100);
  });
});

// #2580 «Hvem sitt utslag»: the four formats read the same field through one
// parser. Off = the key is left out of mode_config; a value that is not an
// option or does not fit 18 holes is bad_min_tee_shots, in draft too.
describe('buildGameInsertPayload — min_tee_shots (#2580)', () => {
  const FORMATS: Array<[string, Record<string, string>]> = [
    ['texas_scramble', { texas_team_size: '4', texas_team_handicap_pct: '10' }],
    ['ambrose', { ambrose_team_size: '4', ambrose_team_handicap_pct: '12.5' }],
    ['florida_scramble', { florida_team_size: '4', florida_team_handicap_pct: '10' }],
    ['shamble', { shamble_team_size: '4', shamble_variant: 'shamble', shamble_scoring: 'net' }],
  ];
  const CASES: Array<[string, string | undefined, number | null | 'bad_min_tee_shots']> = [
    ['valid', '4', 4],
    ['off (empty)', '', null],
    ['off (missing)', undefined, null],
    ['not an option', '7', 'bad_min_tee_shots'],
    ['not a number', 'fire', 'bad_min_tee_shots'],
    ['does not fit 18 holes for four', '5', 'bad_min_tee_shots'],
  ];
  const ROWS = FORMATS.flatMap(([mode, fields]) =>
    CASES.map(([label, value, expected]) => [mode, label, fields, value, expected] as const),
  );

  it.each(ROWS)('%s, %s', (mode, _label, fields, value, expected) => {
    const entries: Record<string, string> = {
      name: 'Firmagolfen',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: mode,
      ...fields,
    };
    if (value !== undefined) entries.min_tee_shots = value;
    const result = buildGameInsertPayload(fd(entries), 'draft');
    if (expected === 'bad_min_tee_shots') {
      expect(result.errorCode).toBe('bad_min_tee_shots');
      return;
    }
    expect(result.errorCode).toBeUndefined();
    const config = result.mode_config as Record<string, unknown>;
    if (expected === null) expect(config).not.toHaveProperty('min_tee_shots');
    else expect(config.min_tee_shots).toBe(expected);
  });

  it('a pair can take 6', () => {
    const result = buildGameInsertPayload(
      fd({
        name: 'Firmagolfen',
        course_id: 'c1',
        tee_box_id: 't1',
        game_mode: 'texas_scramble',
        texas_team_size: '2',
        texas_team_handicap_pct: '25',
        min_tee_shots: '6',
      }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect((result.mode_config as Record<string, unknown>).min_tee_shots).toBe(6);
  });

  it('a format that does not count tee shots ignores the field', () => {
    const result = buildGameInsertPayload(
      fd({ name: 'Firmagolfen', course_id: 'c1', tee_box_id: 't1', game_mode: 'best_ball', min_tee_shots: '4' }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).not.toHaveProperty('min_tee_shots');
  });
});

// #2569 — ujevne lag. Et lag kan ha `team_size` eller én spiller mindre der
// formatet har den størrelsen (`allowedTeamSizes`), og minst ett lag er fullt.
describe('buildGameInsertPayload — ujevne lag (#2569)', () => {
  const SIZE_FIELD = {
    texas_scramble: 'texas_team_size',
    ambrose: 'ambrose_team_size',
    florida_scramble: 'florida_team_size',
    shamble: 'shamble_team_size',
  } as const;
  const PCT_FIELD = {
    texas_scramble: ['texas_team_handicap_pct', '20'],
    ambrose: ['ambrose_team_handicap_pct', '12.5'],
    florida_scramble: ['florida_team_handicap_pct', '20'],
  } as const;

  function scrambleFd(
    mode: keyof typeof SIZE_FIELD,
    teamSize: number,
    teamCounts: number[],
    extras: Record<string, string> = {},
  ): FormData {
    const base: Record<string, string> = {
      name: 'Ujevne lag',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: mode,
      [SIZE_FIELD[mode]]: String(teamSize),
    };
    if (mode !== 'shamble') {
      const [field, pct] = PCT_FIELD[mode];
      base[field] = String(Number(pct) * (4 / teamSize));
    }
    let i = 0;
    teamCounts.forEach((count, t) => {
      for (let m = 0; m < count; m++, i++) {
        base[`player_${i}_id`] = `t${t + 1}-${m}`;
        base[`player_${i}_team`] = String(t + 1);
      }
    });
    return fd({ ...base, ...extras });
  }

  it('Texas à 4 med 4/4/3 publiseres, lagstørrelsen står på 4', () => {
    const result = buildGameInsertPayload(scrambleFd('texas_scramble', 4, [4, 4, 3]), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.players).toHaveLength(11);
    expect(result.mode_config).toMatchObject({ team_size: 4, teams_count: 3 });
  });

  it.each([
    ['ambrose', 4, [4, 4, 3]],
    ['florida_scramble', 4, [4, 3]],
    ['shamble', 4, [4, 3, 3, 3]],
    ['texas_scramble', 3, [3, 2]],
  ] as const)('%s à %i med %j publiseres', (mode, size, counts) => {
    expect(buildGameInsertPayload(scrambleFd(mode, size, [...counts]), 'publish').errorCode).toBeUndefined();
  });

  it.each([
    ['texas_scramble', 4, [4, 4, 2], 'et lag på 2 i et 4-mannsspill'],
    ['texas_scramble', 2, [2, 2, 1], 'et lag på én er ingen scramble'],
    ['florida_scramble', 3, [3, 3, 2], 'lag på 2 finnes ikke i Florida'],
    ['texas_scramble', 4, [3, 3], 'ingen fulle lag: det er et spill à 3'],
    ['texas_scramble', 4, [4, 5], 'lag større enn team_size'],
  ] as const)('%s à %i med %j → team_balance (%s)', (mode, size, counts, _why) => {
    expect(buildGameInsertPayload(scrambleFd(mode, size, [...counts]), 'publish').errorCode).toBe(
      'team_balance',
    );
  });

  it('Champagne «3 beste» à 3 med 3/3/2 → team_balance', () => {
    const result = buildGameInsertPayload(
      scrambleFd('shamble', 3, [3, 3, 2], { shamble_variant: 'champagne', shamble_count: '3' }),
      'publish',
    );
    expect(result.errorCode).toBe('team_balance');
  });

  it('Champagne «3 beste» à 4 med 4/3: laget på 3 teller alle tre, publiseres', () => {
    const result = buildGameInsertPayload(
      scrambleFd('shamble', 4, [4, 3], { shamble_variant: 'champagne', shamble_count: '3' }),
      'publish',
    );
    expect(result.errorCode).toBeUndefined();
  });

  it('utkast sjekker ikke lagbalansen, som før', () => {
    expect(
      buildGameInsertPayload(scrambleFd('texas_scramble', 4, [4, 2]), 'draft').errorCode,
    ).toBeUndefined();
  });
});

// #2460: «Gjenta hver uke» is fail-closed. The form's `repeat_weekly=1` only
// counts when the caller has decided the round may repeat (canRepeatWeekly).
describe('buildGameInsertPayload — repeat_weekly (#2460)', () => {
  const base = { name: 'Lørdagsrunden', game_mode: 'stableford', stableford_team_size: '1' };

  it('is on when the form says so and the caller allows it', () => {
    const result = buildGameInsertPayload(fd({ ...base, repeat_weekly: '1' }), 'draft', {
      repeatAllowed: true,
    });
    expect(result.repeat_weekly).toBe(true);
  });

  it('is off when the caller does not allow it, whatever the form says', () => {
    expect(
      buildGameInsertPayload(fd({ ...base, repeat_weekly: '1' }), 'draft', { repeatAllowed: false })
        .repeat_weekly,
    ).toBe(false);
    expect(buildGameInsertPayload(fd({ ...base, repeat_weekly: '1' }), 'draft').repeat_weekly).toBe(
      false,
    );
  });

  it('is off when the switch is off', () => {
    expect(
      buildGameInsertPayload(fd({ ...base, repeat_weekly: '' }), 'draft', { repeatAllowed: true })
        .repeat_weekly,
    ).toBe(false);
  });

  it('is off on an error payload', () => {
    expect(
      buildGameInsertPayload(fd({ repeat_weekly: '1' }), 'draft', { repeatAllowed: true })
        .repeat_weekly,
    ).toBe(false);
  });
});

// #2450: «Minn gjengen på runden». The switch posts '1' or ''; a form without
// the field is on, the column's default, so an older client never turns it off.
describe('buildGameInsertPayload — evening_reminder (#2450)', () => {
  const base = { name: 'Lørdagsrunden', game_mode: 'stableford', stableford_team_size: '1' };

  it('is on when the form says so, and off when the switch is off', () => {
    expect(buildGameInsertPayload(fd({ ...base, evening_reminder: '1' }), 'draft').evening_reminder).toBe(true);
    expect(buildGameInsertPayload(fd({ ...base, evening_reminder: '' }), 'draft').evening_reminder).toBe(false);
  });

  it('a post without the field is on', () => {
    expect(buildGameInsertPayload(fd(base), 'draft').evening_reminder).toBe(true);
    expect(buildGameInsertPayload(fd(base), 'publish').evening_reminder).toBe(true);
  });

  it('is on, the default, on an error payload', () => {
    expect(buildGameInsertPayload(fd({ evening_reminder: '' }), 'draft').evening_reminder).toBe(true);
  });
});

// #2451: the minutes between the flights are fail-closed too. They count only
// for a standalone round (the caller's `teeIntervalAllowed`) in a format that
// can go out in more than one group, and only as 8, 10 or 12.
describe('buildGameInsertPayload — tee_interval_minutes (#2451)', () => {
  const solo = { name: 'Lørdagsrunden', game_mode: 'stableford', stableford_team_size: '1' };

  it('keeps 8, 10 or 12 when the caller allows start times', () => {
    for (const minutes of ['8', '10', '12']) {
      const result = buildGameInsertPayload(fd({ ...solo, tee_interval_minutes: minutes }), 'draft', {
        teeIntervalAllowed: true,
      });
      expect(result.tee_interval_minutes).toBe(Number(minutes));
    }
  });

  it('is null for a cup match (the caller does not allow it), whatever the form says', () => {
    expect(
      buildGameInsertPayload(fd({ ...solo, tee_interval_minutes: '10' }), 'draft', {
        teeIntervalAllowed: false,
      }).tee_interval_minutes,
    ).toBeNull();
    expect(
      buildGameInsertPayload(fd({ ...solo, tee_interval_minutes: '10' }), 'draft').tee_interval_minutes,
    ).toBeNull();
  });

  it('is null for an empty field or a value that is not a choice', () => {
    for (const raw of ['', '9', '15', 'ti', '10.5']) {
      expect(
        buildGameInsertPayload(fd({ ...solo, tee_interval_minutes: raw }), 'draft', {
          teeIntervalAllowed: true,
        }).tee_interval_minutes,
      ).toBeNull();
    }
  });

  it('is null for a format that always goes out as one group', () => {
    const wolf = { name: 'Wolf', game_mode: 'wolf', tee_interval_minutes: '10' };
    const result = buildGameInsertPayload(fd(wolf), 'draft', { teeIntervalAllowed: true });
    expect(result.errorCode).toBeUndefined();
    expect(result.tee_interval_minutes).toBeNull();
  });

  it('is null on an error payload', () => {
    expect(
      buildGameInsertPayload(fd({ tee_interval_minutes: '10' }), 'draft', { teeIntervalAllowed: true })
        .tee_interval_minutes,
    ).toBeNull();
  });
});

// #3002 (F23): the scramble form says how the team handicap is taken,
// `<prefix>_team_handicap_rule`: `ngf` = NGF's weighting per player, `pct` =
// the organiser's share. An app build from before #3002 sends no field: no
// key, so the engine keeps the share of the sum.
describe('buildGameInsertPayload — scramble team_handicap_rule (#3002, F23)', () => {
  const FORMATS = [
    { mode: 'texas_scramble', prefix: 'texas', size: '4', pct: '10', ngfPct: 10 },
    { mode: 'ambrose', prefix: 'ambrose', size: '2', pct: '25', ngfPct: 25 },
    { mode: 'florida_scramble', prefix: 'florida', size: '3', pct: '15', ngfPct: 15 },
  ] as const;
  const form = (f: (typeof FORMATS)[number], extras: Record<string, string>) =>
    fd({
      name: 'Scramble',
      course_id: 'c1',
      tee_box_id: 't1',
      game_mode: f.mode,
      [`${f.prefix}_team_size`]: f.size,
      [`${f.prefix}_team_handicap_pct`]: f.pct,
      ...extras,
    });

  // The owner 27.11.2026, «B: formelen»: Ambrose's «Standard» is its formula,
  // so NGF's weighting is not offered there and the validator refuses it.
  it.each(FORMATS.filter((f) => f.mode !== 'ambrose'))('$mode: ngf → ngf_weighted, with the start value for the team size as the share', (f) => {
    // The organiser's typed share is not the rule here; the stored share is
    // the format's start value, so an older app build shows a known number.
    const result = buildGameInsertPayload(
      form(f, { [`${f.prefix}_team_handicap_rule`]: 'ngf', [`${f.prefix}_team_handicap_pct`]: '0' }),
      'draft',
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toMatchObject({ team_handicap_rule: 'ngf_weighted', team_handicap_pct: f.ngfPct });
  });

  it.each(FORMATS)('$mode: pct → sum_pct with the typed share', (f) => {
    const result = buildGameInsertPayload(form(f, { [`${f.prefix}_team_handicap_rule`]: 'pct' }), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toMatchObject({ team_handicap_rule: 'sum_pct', team_handicap_pct: Number(f.pct) });
  });

  it.each(FORMATS)('$mode: no field (an older app build) → no key, the share as before', (f) => {
    const result = buildGameInsertPayload(form(f, {}), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).not.toHaveProperty('team_handicap_rule');
    expect(result.mode_config).toMatchObject({ team_handicap_pct: Number(f.pct) });
  });

  it.each(FORMATS)('$mode: an unknown rule → bad_allowance', (f) => {
    const result = buildGameInsertPayload(form(f, { [`${f.prefix}_team_handicap_rule`]: 'snitt' }), 'draft');
    expect(result.errorCode).toBe('bad_allowance');
  });

  it('pct with a share outside the limit is still bad_allowance', () => {
    const result = buildGameInsertPayload(
      form(FORMATS[0], { texas_team_handicap_rule: 'pct', texas_team_handicap_pct: '40' }),
      'draft',
    );
    expect(result.errorCode).toBe('bad_allowance');
  });
});

// #3002 (F24): patsome's share on holes 1–6, `patsome_fourball_allowance_pct`,
// a whole 0–100. No field (an older app build) → no key, full handicap.
describe('buildGameInsertPayload — patsome_fourball_allowance_pct (#3002, F24)', () => {
  const form = (extras: Record<string, string>) =>
    fd({ name: 'Patsome', course_id: 'c1', tee_box_id: 't1', game_mode: 'patsome', ...extras });

  it.each([
    { raw: '85', expected: 85 },
    { raw: '0', expected: 0 },
    { raw: '100', expected: 100 },
  ])('$raw → fourball_allowance_pct $expected', ({ raw, expected }) => {
    const result = buildGameInsertPayload(form({ patsome_fourball_allowance_pct: raw }), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toMatchObject({ fourball_allowance_pct: expected });
  });

  it('no field → no key', () => {
    const result = buildGameInsertPayload(form({}), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).not.toHaveProperty('fourball_allowance_pct');
  });

  it.each(['101', '-1', '85.5', 'åtti'])('%s → bad_allowance', (raw) => {
    const result = buildGameInsertPayload(form({ patsome_fourball_allowance_pct: raw }), 'draft');
    expect(result.errorCode).toBe('bad_allowance');
  });
});

// #3002, trap 4: one home for which scramble formats offer NGF's weighting
// (`offersNgfWeighting`). The web field, the app and the validator read it;
// this test holds the validator to it for every scramble format.
describe('buildGameInsertPayload — the weighting is offered exactly where the field offers it (#3002)', () => {
  const SIZES = { texas_scramble: ['texas', '4'], ambrose: ['ambrose', '4'], florida_scramble: ['florida', '4'] } as const;
  it.each(Object.keys(SIZES) as (keyof typeof SIZES)[])('%s', (mode) => {
    const [prefix, size] = SIZES[mode];
    const result = buildGameInsertPayload(
      fd({
        name: 'Scramble',
        course_id: 'c1',
        tee_box_id: 't1',
        game_mode: mode,
        [`${prefix}_team_size`]: size,
        [`${prefix}_team_handicap_pct`]: '10',
        [`${prefix}_team_handicap_rule`]: 'ngf',
      }),
      'draft',
    );
    if (offersNgfWeighting(mode)) {
      expect(result.errorCode).toBeUndefined();
      expect(result.mode_config).toMatchObject({ team_handicap_rule: 'ngf_weighted' });
    } else {
      expect(result.errorCode).toBe('bad_allowance');
    }
  });
});

// #3198: the holes are fail-closed like the interval above: only a caller that
// says the organiser decides (`newRoundHoles`) lets the posted choice through.
describe('buildGameInsertPayload — hole_range (#3198)', () => {
  const match = { name: 'Matchen', game_mode: 'singles_matchplay' };
  const holeRule = { kind: 'choice', choice: 'full' } as const;

  it('takes the posted choice for a match play round of its own', () => {
    const result = buildGameInsertPayload(fd({ ...match, hole_choice: 'back9' }), 'draft', { holeRule });
    expect(result.errorCode).toBeUndefined();
    expect(result.hole_range).toEqual({ from: 10, to: 18 });
  });

  it('is all 18 without a choice, for another format, and when the caller does not say', () => {
    const full = { from: 1, to: 18 };
    expect(buildGameInsertPayload(fd(match), 'draft', { holeRule }).hole_range).toEqual(full);
    expect(
      buildGameInsertPayload(
        fd({ name: 'Runden', game_mode: 'stableford', stableford_team_size: '1', hole_choice: 'front9' }),
        'draft',
        { holeRule },
      ).hole_range,
    ).toEqual(full);
    expect(buildGameInsertPayload(fd({ ...match, hole_choice: 'front9' }), 'draft').hole_range).toEqual(full);
  });
});

describe('buildGameInsertPayload — mini_cup (#3199)', () => {
  function miniCupFd(n: number, extra: Record<string, string> = {}): FormData {
    const data = new FormData();
    data.set('name', 'Minicupen');
    data.set('course_id', 'c1');
    data.set('tee_box_id', 't1');
    data.set('game_mode', 'mini_cup');
    data.set('registration_mode', 'invite_only');
    for (let i = 0; i < n; i++) data.set(`player_${i}_id`, `player-${i}`);
    for (const [key, value] of Object.entries(extra)) data.set(key, value);
    return data;
  }
  const seatsOf = (fd: FormData) =>
    buildGameInsertPayload(fd, 'publish').players.map((p) => [p.user_id, p.team_number, p.flight_number]);

  it('urørt: 1 mot 2, 3 mot 4 og sist vunnet hull, i den rekkefølgen spillerne står', () => {
    const result = buildGameInsertPayload(miniCupFd(4), 'publish');
    expect(result.errorCode).toBeUndefined();
    expect(result.mode_config).toEqual(buildMiniCupConfig());
    expect(seatsOf(miniCupFd(4))).toEqual([
      ['player-0', 1, 1],
      ['player-1', 2, 1],
      ['player-2', 3, 1],
      ['player-3', 4, 1],
    ]);
  });

  it('arrangørens oppsett og regel blir lagret', () => {
    const result = buildGameInsertPayload(
      miniCupFd(4, { mini_cup_pairing: '13-24', mini_cup_tie: 'fewest_strokes' }),
      'publish',
    );
    expect(result.mode_config).toEqual(buildMiniCupConfig({ pairing: '13-24', tie: 'fewest_strokes' }));
  });

  it('plassene som er sendt, står, og en spiller uten plass får den ledige', () => {
    const fd = miniCupFd(4, { player_0_team: '4', player_1_team: '2', player_3_team: '1' });
    expect(seatsOf(fd).map(([, seat]) => seat)).toEqual([4, 2, 3, 1]);
  });

  it.each([
    ['samme plass to ganger', { player_0_team: '2', player_1_team: '2' }],
    ['en plass som ikke finnes', { player_0_team: '5' }],
    ['noe som ikke er et tall', { player_0_team: 'a' }],
  ])('%s → bad_team', (_label, extra) => {
    expect(buildGameInsertPayload(miniCupFd(4, extra), 'publish').errorCode).toBe('bad_team');
  });

  it.each([
    ['mini_cup_pairing', '12-43'],
    ['mini_cup_tie', 'extra_holes'],
  ])('en ukjent verdi i %s blir avvist, ikke byttet ut', (field, value) => {
    expect(buildGameInsertPayload(miniCupFd(4, { [field]: value }), 'publish').errorCode).toBe(
      'unsupported_mode_size_combo',
    );
  });

  it.each([
    [3, 'min_players_for_mode'],
    [5, 'too_many_players_for_mode'],
  ])('publisering med %i spillere → %s', (n, code) => {
    expect(buildGameInsertPayload(miniCupFd(n), 'publish').errorCode).toBe(code);
  });

  it.each(['draft', 'publish'] as const)('skjult stilling blir avvist (%s)', (mode) => {
    const hidden = miniCupFd(4, { score_visibility: 'reveal' });
    expect(buildGameInsertPayload(hidden, mode).errorCode).toBe('mini_cup_hidden_standings');
    const open = buildGameInsertPayload(miniCupFd(4, { score_visibility: 'live' }), mode);
    expect(open.errorCode).toBeUndefined();
  });

  it.each(['draft', 'publish'] as const)('shotgun-start blir avvist (%s)', (mode) => {
    const start = (start_type: string) => buildGameInsertPayload(miniCupFd(4, { start_type }), mode).errorCode;
    expect(start('shotgun')).toBe('mini_cup_shotgun');
    expect(start('first_tee')).toBeUndefined();
  });

  it('et utkast med to spillere går, og de får plass 1 og 2', () => {
    const result = buildGameInsertPayload(miniCupFd(2), 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players.map((p) => p.team_number)).toEqual([1, 2]);
  });

  it('andelen av handicapet lagres på spillet, som i matchplay for to', () => {
    expect(buildGameInsertPayload(miniCupFd(4, { hcp_allowance_pct: '85' }), 'publish').hcp_allowance_pct).toBe(85);
  });
});

describe('buildGameInsertPayload — mixed_round (#3209)', () => {
  function mixedFd(n: number, extra: Record<string, string> = {}): FormData {
    const data = new FormData();
    data.set('name', 'Kompisrunden');
    data.set('course_id', 'c1');
    data.set('tee_box_id', 't1');
    data.set('game_mode', 'mixed_round');
    data.set('registration_mode', 'invite_only');
    data.set('mixed_round_setup', JSON.stringify(MIXED_ROUND_SETUP));
    for (let i = 0; i < n; i++) data.set(`player_${i}_id`, `player-${i}`);
    for (const [key, value] of Object.entries(extra)) data.set(key, value);
    return data;
  }
  const save = (n: number, extra?: Record<string, string>, mode: 'draft' | 'publish' = 'publish') =>
    buildGameInsertPayload(mixedFd(n, extra), mode);

  it('oppsettet lagres uendret, og spillerne får plass 1–4 i samme flight', () => {
    const result = save(4);
    expect(result.errorCode).toBeUndefined();
    expect(result.game_mode).toBe('mixed_round');
    expect(result.mode_config).toEqual(MIXED_ROUND_SETUP);
    expect(result.players.map((p) => [p.user_id, p.team_number, p.flight_number])).toEqual([
      ['player-0', 1, 1],
      ['player-1', 2, 1],
      ['player-2', 3, 1],
      ['player-3', 4, 1],
    ]);
  });

  it('plassene som er sendt, står, og en spiller uten plass får den ledige', () => {
    const { players } = save(4, { player_0_team: '4', player_1_team: '2', player_3_team: '1' });
    expect(players.map((p) => p.team_number)).toEqual([4, 2, 3, 1]);
  });

  it.each([
    ['samme plass to ganger', { player_0_team: '2', player_1_team: '2' }],
    ['en plass som ikke finnes', { player_0_team: '5' }],
  ])('%s → bad_team', (_label, extra) => {
    expect(save(4, extra).errorCode).toBe('bad_team');
  });

  it.each([
    ['ikke sendt', ''],
    ['ikke JSON', '{"kind":'],
    ['null', 'null'],
    ['et oppsett med et hull som mangler', JSON.stringify({ ...MIXED_ROUND_SETUP, parts: MIXED_ROUND_SETUP.parts.slice(1) })],
    ['en nøkkel denne versjonen ikke kjenner', JSON.stringify({ ...MIXED_ROUND_SETUP, bonus: 1 })],
  ])('oppsettet er %s → mixed_round_setup_unreadable, også i et utkast', (_label, mixed_round_setup) => {
    expect(save(4, { mixed_round_setup }).errorCode).toBe('mixed_round_setup_unreadable');
    expect(save(4, { mixed_round_setup }, 'draft').errorCode).toBe('mixed_round_setup_unreadable');
  });

  it.each([
    [3, 'min_players_for_mode'],
    [5, 'too_many_players_for_mode'],
  ])('publisering med %i spillere → %s', (n, code) => {
    expect(save(n).errorCode).toBe(code);
  });

  it.each(['draft', 'publish'] as const)('shotgun-start blir avvist, og skjult stilling er lov (%s)', (mode) => {
    expect(save(4, { start_type: 'shotgun' }, mode).errorCode).toBe('mixed_round_shotgun');
    expect(save(4, { start_type: 'first_tee' }, mode).errorCode).toBeUndefined();
    const hidden = save(4, { score_visibility: 'reveal' }, mode);
    expect(hidden.errorCode).toBeUndefined();
    expect(hidden.score_visibility).toBe('reveal');
  });

  it('et utkast med to spillere går, og den generelle andelen brukes ikke', () => {
    const result = save(2, { hcp_allowance_pct: '85' }, 'draft');
    expect(result.errorCode).toBeUndefined();
    expect(result.players.map((p) => p.team_number)).toEqual([1, 2]);
    expect(result.hcp_allowance_pct).toBe(100);
  });
});
