import { describe, it, expect } from 'vitest';
import { parseNotificationPayload, type NotificationKind } from './types';

describe('parseNotificationPayload', () => {
  // #2759: the fields that let a row say whose card it means. Older rows have none of them.
  it('scorecard_rejected: the copy to the one who delivered carries the owner\'s id', () => {
    const id = '11111111-1111-1111-1111-111111111111';
    expect(
      parseNotificationPayload('scorecard_rejected', { game_id: id, player_name: 'Marte', player_id: id }).payload,
    ).toMatchObject({ player_id: id });
    expect(() =>
      parseNotificationPayload('scorecard_rejected', { game_id: id, player_id: 'ikke-en-id' }),
    ).toThrow();
  });

  it('deliver_reminder: a reminder for kept cards names them', () => {
    const id = '11111111-1111-1111-1111-111111111111';
    expect(
      parseNotificationPayload('deliver_reminder', { game_id: id, game_name: 'X', others_count: 1, card_user_ids: [id] }).payload,
    ).toMatchObject({ card_user_ids: [id] });
    expect(parseNotificationPayload('deliver_reminder', { game_id: id, game_name: 'X', others_count: 1 }).payload).not.toHaveProperty('card_user_ids');
    expect(() =>
      parseNotificationPayload('deliver_reminder', { game_id: id, game_name: 'X', card_user_ids: [] }),
    ).toThrow();
  });

  it('aksepterer gyldig invite-payload', () => {
    const result = parseNotificationPayload('invite', {
      game_id: '11111111-1111-1111-1111-111111111111',
      game_name: 'Hauger Open',
      invited_by_name: 'Per',
    });
    expect(result.kind).toBe('invite');
    expect(result.payload.game_name).toBe('Hauger Open');
  });

  it('#3099: the tee-off kinds keep the round\'s timezone, and a row without one still parses', () => {
    const base = {
      game_id: '11111111-1111-1111-1111-111111111111',
      game_name: 'Hauger Open',
      tee_off_at: '2026-12-20T06:00:00.000Z',
    };
    expect(parseNotificationPayload('tee_time_changed', { ...base, timezone: 'Asia/Dubai' }).payload).toHaveProperty(
      'timezone',
      'Asia/Dubai',
    );
    expect(parseNotificationPayload('tee_time_changed', base).payload).not.toHaveProperty('timezone');
    expect(
      parseNotificationPayload('game_cancelled', { game_name: 'X', tee_off_at: base.tee_off_at, timezone: 'Asia/Dubai' })
        .payload,
    ).toHaveProperty('timezone', 'Asia/Dubai');
    expect(
      parseNotificationPayload('game_moved', { ...base, course_changed: false, moved_by_name: null, timezone: 'Asia/Dubai' })
        .payload,
    ).toHaveProperty('timezone', 'Asia/Dubai');
    expect(
      parseNotificationPayload('invite', { ...base, invited_by_name: 'Per', timezone: 'Asia/Dubai' }).payload,
    ).toHaveProperty('timezone', 'Asia/Dubai');
  });

  it('#2632: game_finished tar report_start, men ikke over 200 tegn', () => {
    const base = {
      game_id: '11111111-1111-1111-1111-111111111111',
      game_name: 'Hauger Open',
    };
    expect(parseNotificationPayload('game_finished', base).payload).toEqual(base);
    expect(
      parseNotificationPayload('game_finished', { ...base, report_start: 'x'.repeat(200) }).payload,
    ).toHaveProperty('report_start');
    expect(() =>
      parseNotificationPayload('game_finished', { ...base, report_start: 'x'.repeat(201) }),
    ).toThrow();
  });

  it('aviser invite-payload uten game_id', () => {
    expect(() =>
      parseNotificationPayload('invite', { game_name: 'X', invited_by_name: 'Y' }),
    ).toThrow();
  });

  it('aksepterer alle 5 game-scoped kind-verdier', () => {
    const kinds: NotificationKind[] = [
      'invite',
      'peer_approval_request',
      'scorecard_submitted',
      'scorecard_approved',
      'game_finished',
    ];
    for (const kind of kinds) {
      expect(() =>
        parseNotificationPayload(kind, {
          game_id: '11111111-1111-1111-1111-111111111111',
          game_name: 'X',
          ...(kind === 'invite' && { invited_by_name: 'Per' }),
          ...(kind === 'peer_approval_request' && { submitter_name: 'Per' }),
          ...(kind === 'scorecard_submitted' && { player_name: 'Per' }),
          ...(kind === 'scorecard_approved' && { approver_name: 'Per' }),
        }),
      ).not.toThrow();
    }
  });

  describe('product_update', () => {
    const validSourceId = '22222222-2222-2222-2222-222222222222';

    it('aksepterer minimal payload (kun obligatoriske felter)', () => {
      const result = parseNotificationPayload('product_update', {
        source_id: validSourceId,
        title: 'Texas scramble er ute!',
        body: 'Ny modus tilgjengelig.',
      });
      expect(result.kind).toBe('product_update');
      expect(result.payload.title).toBe('Texas scramble er ute!');
    });

    it('aksepterer full payload med link + cta_label', () => {
      const result = parseNotificationPayload('product_update', {
        source_id: validSourceId,
        title: 'Sideturneringen vokser',
        body: '14 nye bonus-kategorier å jakte på.',
        link: '/admin/games/new',
        cta_label: 'Prøv det',
      });
      const payload = result.payload as { link?: string };
      expect(payload.link).toBe('/admin/games/new');
    });

    it('avviser eksterne links (link må starte med /)', () => {
      expect(() =>
        parseNotificationPayload('product_update', {
          source_id: validSourceId,
          title: 'X',
          body: 'Y',
          link: 'https://example.com',
        }),
      ).toThrow();
    });

    it('avviser payload uten title', () => {
      expect(() =>
        parseNotificationPayload('product_update', {
          source_id: validSourceId,
          body: 'Y',
        }),
      ).toThrow();
    });

    it('avviser tom title', () => {
      expect(() =>
        parseNotificationPayload('product_update', {
          source_id: validSourceId,
          title: '',
          body: 'Y',
        }),
      ).toThrow();
    });
  });

  describe('selv-påmelding kinds (issue #199)', () => {
    const validUuid = '11111111-1111-1111-1111-111111111111';
    const validShortId = 'k7m3p9qx';

    it('team_invite krever game_short_id i 8-char base36-format', () => {
      const result = parseNotificationPayload('team_invite', {
        game_id: validUuid,
        game_short_id: validShortId,
        game_name: 'Sommercup',
        team_name: 'Skogen',
        invited_by_name: 'Per',
        request_id: validUuid,
      });
      expect(result.payload.team_name).toBe('Skogen');
    });

    it('avviser team_invite med ugyldig short_id (uppercase)', () => {
      expect(() =>
        parseNotificationPayload('team_invite', {
          game_id: validUuid,
          game_short_id: 'K7M3P9QX',
          game_name: 'X',
          team_name: 'Y',
          invited_by_name: 'Z',
          request_id: validUuid,
        }),
      ).toThrow();
    });

    it('registration_request aksepterer med valgfri message', () => {
      const result = parseNotificationPayload('registration_request', {
        game_id: validUuid,
        game_name: 'Klubbcup',
        requester_name: 'Per',
        request_id: validUuid,
        message: 'Gleder meg!',
      });
      expect(result.payload.requester_name).toBe('Per');
    });

    it('registration_approved krever bare game_id og game_name', () => {
      const result = parseNotificationPayload('registration_approved', {
        game_id: validUuid,
        game_name: 'Vinterklassikeren',
      });
      expect(result.payload.game_name).toBe('Vinterklassikeren');
    });

    it('registration_rejected aksepterer valgfri reason', () => {
      const result = parseNotificationPayload('registration_rejected', {
        game_id: validUuid,
        game_name: 'Klubbcup',
        reason: 'Spillet er fullt',
      });
      expect(result.payload.reason).toBe('Spillet er fullt');
    });

    it('team_member_withdrew krever short_id + withdrawn_player_name', () => {
      const result = parseNotificationPayload('team_member_withdrew', {
        game_id: validUuid,
        game_short_id: validShortId,
        game_name: 'Sommercup',
        withdrawn_player_name: 'Per',
        team_name: 'Skogen',
      });
      expect(result.payload.withdrawn_player_name).toBe('Per');
    });

    it('#3192: what happened on the team is kept', () => {
      const game = { game_id: validUuid, game_name: 'Sommercup' };
      expect(
        parseNotificationPayload('team_member_withdrew', { ...game, game_short_id: validShortId, said_no: true }).payload.said_no,
      ).toBe(true);
      for (const reason_code of ['captain_withdrew', 'team_removed', 'team_removed_still_in_round']) {
        expect(parseNotificationPayload('registration_rejected', { ...game, reason_code }).payload.reason_code).toBe(reason_code);
      }
    });
  });

  describe('game_moved (#2480)', () => {
    const validUuid = '11111111-1111-1111-1111-111111111111';
    const valid = {
      game_id: validUuid,
      game_name: 'Lørdagsrunden',
      tee_off_at: '2026-10-04T07:00:00.000Z',
      course_changed: false,
      moved_by_name: null,
    };

    it('aksepterer gyldig payload, også uten navn på den som flyttet', () => {
      expect(parseNotificationPayload('game_moved', valid).payload).toEqual(valid);
    });

    it('avviser en tee-tid som ikke er en dato, og payload uten course_changed', () => {
      expect(() => parseNotificationPayload('game_moved', { ...valid, tee_off_at: 'søndag' })).toThrow();
      const { course_changed: _omit, ...withoutFlag } = valid;
      expect(() => parseNotificationPayload('game_moved', withoutFlag)).toThrow();
    });
  });

  describe('organizer_evening_status (#2483)', () => {
    const valid = {
      game_id: '11111111-1111-1111-1111-111111111111',
      game_name: 'Lørdagsrunden',
      tee_off_at: '2026-11-21T08:00:00.000Z',
      confirmed: 7,
      total: 8,
      unanswered_names: ['Kari'],
      unanswered_more: 0,
    };

    it('aksepterer gyldig payload, også når alle har bekreftet', () => {
      expect(parseNotificationPayload('organizer_evening_status', valid).payload).toEqual(valid);
      const all = { ...valid, confirmed: 8, unanswered_names: [] };
      expect(parseNotificationPayload('organizer_evening_status', all).payload).toEqual(all);
    });

    it('avviser tom liste, tomt navn og en tee-tid som ikke er en dato', () => {
      expect(() => parseNotificationPayload('organizer_evening_status', { ...valid, total: 0 })).toThrow();
      expect(() =>
        parseNotificationPayload('organizer_evening_status', { ...valid, unanswered_names: [''] }),
      ).toThrow();
      expect(() =>
        parseNotificationPayload('organizer_evening_status', { ...valid, tee_off_at: 'i morgen' }),
      ).toThrow();
    });
  });

  describe('player_evening_reminder (#2450)', () => {
    const valid = {
      game_id: '11111111-1111-1111-1111-111111111111',
      game_name: 'Lørdagsrunden',
      tee_off_at: '2026-11-21T08:00:00.000Z',
      timezone: 'Europe/Oslo',
      course_name: 'Byneset North',
      tee_name: 'Gul',
      flight_number: 1,
      flight_mates: ['Marte', 'Jonas', 'Anders'],
      flight_mates_more: 0,
    };

    it('aksepterer gyldig payload, også uten flight, tee og bane', () => {
      expect(parseNotificationPayload('player_evening_reminder', valid).payload).toEqual(valid);
      const bare = { ...valid, course_name: null, tee_name: null, flight_number: null, flight_mates: [] };
      expect(parseNotificationPayload('player_evening_reminder', bare).payload).toEqual(bare);
    });

    it('avviser tomt navn, flight 0, en tid som ikke er en dato og manglende klokke', () => {
      expect(() =>
        parseNotificationPayload('player_evening_reminder', { ...valid, flight_mates: [''] }),
      ).toThrow();
      expect(() =>
        parseNotificationPayload('player_evening_reminder', { ...valid, flight_number: 0 }),
      ).toThrow();
      expect(() =>
        parseNotificationPayload('player_evening_reminder', { ...valid, tee_off_at: 'i morgen' }),
      ).toThrow();
      const { timezone: _zone, ...noZone } = valid;
      expect(() => parseNotificationPayload('player_evening_reminder', noZone)).toThrow();
    });
  });

  describe('kavalkade_open (#3043)', () => {
    it('aksepterer året, og bare det', () => {
      expect(parseNotificationPayload('kavalkade_open', { year: 2026 }).payload).toEqual({ year: 2026 });
    });

    it('avviser et år som mangler, er tekst eller ikke er et helt tall', () => {
      expect(() => parseNotificationPayload('kavalkade_open', {})).toThrow();
      expect(() => parseNotificationPayload('kavalkade_open', { year: '2026' })).toThrow();
      expect(() => parseNotificationPayload('kavalkade_open', { year: 2026.5 })).toThrow();
    });
  });

  describe('player_added (#463)', () => {
    const validUuid = '11111111-1111-1111-1111-111111111111';

    it('aksepterer gyldig player_added-payload', () => {
      const result = parseNotificationPayload('player_added', {
        game_id: validUuid,
        game_name: 'Sommercup',
        added_by_name: 'Per',
      });
      expect(result.kind).toBe('player_added');
      expect(result.payload.added_by_name).toBe('Per');
    });

    it('avviser player_added uten added_by_name', () => {
      expect(() =>
        parseNotificationPayload('player_added', {
          game_id: validUuid,
          game_name: 'X',
        }),
      ).toThrow();
    });
  });

  describe('game_started + auto_start_blocked (#502)', () => {
    const validUuid = '11111111-1111-1111-1111-111111111111';

    it('aksepterer gyldig game_started-payload', () => {
      const result = parseNotificationPayload('game_started', {
        game_id: validUuid,
        game_name: 'Byneset North',
      });
      expect(result.kind).toBe('game_started');
      expect(result.payload.game_name).toBe('Byneset North');
    });

    it('aksepterer gyldig auto_start_blocked-payload', () => {
      const result = parseNotificationPayload('auto_start_blocked', {
        game_id: validUuid,
        game_name: 'Byneset North',
        reason: 'incomplete_sides',
      });
      expect(result.payload.reason).toBe('incomplete_sides');
    });

    it('avviser auto_start_blocked uten reason', () => {
      expect(() =>
        parseNotificationPayload('auto_start_blocked', {
          game_id: validUuid,
          game_name: 'X',
        }),
      ).toThrow();
    });
  });

  describe('friend_achievement (#2800)', () => {
    const id = '11111111-1111-1111-1111-111111111111';
    const base = {
      game_id: id,
      player_id: id,
      player_name: 'Ola',
      course_name: 'Bogstad',
      league_id: null,
      moments: [{ kind: 'eagle', hole_number: 4 }],
    };

    it('accepts a friend round and a league round, with or without names', () => {
      expect(parseNotificationPayload('friend_achievement', base).payload).toEqual(base);
      const league = { ...base, league_id: id, player_name: null, course_name: null };
      expect(parseNotificationPayload('friend_achievement', league).payload).toEqual(league);
    });

    it('takes hole-in-one, albatross and eagle, never a birdie', () => {
      const moments = [
        { kind: 'hole_in_one', hole_number: 3 },
        { kind: 'albatross', hole_number: 9 },
        { kind: 'eagle', hole_number: 18 },
      ];
      expect(parseNotificationPayload('friend_achievement', { ...base, moments }).payload.moments).toEqual(moments);
      expect(() =>
        parseNotificationPayload('friend_achievement', { ...base, moments: [{ kind: 'birdie', hole_number: 4 }] }),
      ).toThrow();
    });

    it('refuses an empty list, a hole outside 1–18 and an empty name', () => {
      expect(() => parseNotificationPayload('friend_achievement', { ...base, moments: [] })).toThrow();
      expect(() =>
        parseNotificationPayload('friend_achievement', { ...base, moments: [{ kind: 'eagle', hole_number: 19 }] }),
      ).toThrow();
      expect(() => parseNotificationPayload('friend_achievement', { ...base, player_name: '' })).toThrow();
    });
  });

  describe('rare_shot_shared (#2894)', () => {
    const id = '11111111-1111-1111-1111-111111111111';
    const base = {
      player_id: id,
      player_name: 'Marte L.',
      course_name: 'Bogstad',
      moments: [{ kind: 'hole_in_one', hole_number: 7 }],
    };

    it('accepts a shot with or without names, and has no game id', () => {
      expect(parseNotificationPayload('rare_shot_shared', base).payload).toEqual(base);
      const nameless = { ...base, player_name: null, course_name: null };
      expect(parseNotificationPayload('rare_shot_shared', nameless).payload).toEqual(nameless);
      expect(parseNotificationPayload('rare_shot_shared', { ...base, game_id: id }).payload).not.toHaveProperty('game_id');
    });

    it('takes hole-in-one and albatross, never an eagle (the owner\'s answer 1)', () => {
      const moments = [
        { kind: 'hole_in_one', hole_number: 7 },
        { kind: 'albatross', hole_number: 9 },
      ];
      expect(parseNotificationPayload('rare_shot_shared', { ...base, moments }).payload.moments).toEqual(moments);
      expect(() =>
        parseNotificationPayload('rare_shot_shared', { ...base, moments: [{ kind: 'eagle', hole_number: 4 }] }),
      ).toThrow();
    });

    it('refuses an empty list, a hole outside 1–18, an empty name and a missing player', () => {
      expect(() => parseNotificationPayload('rare_shot_shared', { ...base, moments: [] })).toThrow();
      expect(() =>
        parseNotificationPayload('rare_shot_shared', { ...base, moments: [{ kind: 'albatross', hole_number: 19 }] }),
      ).toThrow();
      expect(() => parseNotificationPayload('rare_shot_shared', { ...base, player_name: '' })).toThrow();
      const { player_id: _omit, ...noPlayer } = base;
      expect(() => parseNotificationPayload('rare_shot_shared', noPlayer)).toThrow();
    });
  });

  describe('achievement_unlocked (#947)', () => {
    const validUuid = '11111111-1111-1111-1111-111111111111';

    it('aksepterer payload med ≥1 moment', () => {
      const result = parseNotificationPayload('achievement_unlocked', {
        game_id: validUuid,
        game_name: 'Lørdagsturneringen',
        moments: [
          { kind: 'hole_in_one', count: 1 },
          { kind: 'turkey', count: 2 },
        ],
      });
      expect(result.kind).toBe('achievement_unlocked');
      expect(result.payload.moments).toHaveLength(2);
    });

    it('avviser tom moments-liste (helperen fyrer aldri uten øyeblikk)', () => {
      expect(() =>
        parseNotificationPayload('achievement_unlocked', {
          game_id: validUuid,
          game_name: 'X',
          moments: [],
        }),
      ).toThrow();
    });

    it('avviser ukjent moment-kind (f.eks. birdie — aldri notabelt)', () => {
      expect(() =>
        parseNotificationPayload('achievement_unlocked', {
          game_id: validUuid,
          game_name: 'X',
          moments: [{ kind: 'birdie', count: 1 }],
        }),
      ).toThrow();
    });

    it('avviser count ≤ 0', () => {
      expect(() =>
        parseNotificationPayload('achievement_unlocked', {
          game_id: validUuid,
          game_name: 'X',
          moments: [{ kind: 'eagle', count: 0 }],
        }),
      ).toThrow();
    });
  });

  describe('idea_built (#984)', () => {
    const validUuid = '33333333-3333-3333-3333-333333333333';

    it('aksepterer payload med submission_id', () => {
      const result = parseNotificationPayload('idea_built', {
        submission_id: validUuid,
      });
      expect(result.kind).toBe('idea_built');
      expect(result.payload.submission_id).toBe(validUuid);
    });

    it('avviser manglende submission_id', () => {
      expect(() => parseNotificationPayload('idea_built', {})).toThrow();
    });

    // #2568: what was built and where it lives — stripped by zod before.
    it('beholder summary og link', () => {
      const result = parseNotificationPayload('idea_built', {
        submission_id: validUuid,
        summary: 'Ryder Cup-oppsettet er klart',
        link: '/spillformater',
      });
      expect(result.payload).toEqual({
        submission_id: validUuid,
        summary: 'Ryder Cup-oppsettet er klart',
        link: '/spillformater',
      });
    });

    it('avviser en ekstern lenke', () => {
      expect(() =>
        parseNotificationPayload('idea_built', {
          submission_id: validUuid,
          summary: 'Ryder Cup',
          link: 'https://x.no',
        }),
      ).toThrow();
    });
  });

  // #2263: the inbox groups and checks delivered cards per card owner, and words
  // a new friendship by how it came about. The fields are optional so rows
  // written before them still parse — and zod strips unknown keys, so a field
  // missing from the schema would never reach the row.
  describe('innboks-feltene (#2263)', () => {
    const gameId = '11111111-1111-1111-1111-111111111111';
    const ownerId = '22222222-2222-2222-2222-222222222222';

    it('peer_approval_request beholder submitter_id', () => {
      const { payload } = parseNotificationPayload('peer_approval_request', {
        game_id: gameId,
        game_name: 'Lørdagsrunden',
        submitter_name: 'Ola',
        submitter_id: ownerId,
      });
      expect(payload.submitter_id).toBe(ownerId);
    });

    it('scorecard_submitted beholder player_id', () => {
      const { payload } = parseNotificationPayload('scorecard_submitted', {
        game_id: gameId,
        game_name: 'Lørdagsrunden',
        player_name: 'Ola',
        player_id: ownerId,
      });
      expect(payload.player_id).toBe(ownerId);
    });

    it.each(['link', 'accept'] as const)('friend_accepted beholder via=%s', (via) => {
      const { payload } = parseNotificationPayload('friend_accepted', {
        actor_id: ownerId,
        actor_name: 'Anders',
        via,
      });
      expect(payload.via).toBe(via);
    });

    it('friend_accepted avviser ukjent via', () => {
      expect(() =>
        parseNotificationPayload('friend_accepted', { actor_id: ownerId, via: 'magic' }),
      ).toThrow();
    });

    it('gamle rader uten feltene parser fortsatt', () => {
      expect(
        parseNotificationPayload('peer_approval_request', { game_id: gameId, game_name: 'X' })
          .payload.submitter_id,
      ).toBeUndefined();
    });
  });

  // #2638: the deadline rides as an instant; the card formats it at render.
  describe('league_round_open / league_round_closing', () => {
    const base = {
      league_id: '00000000-0000-4000-a000-000000000001',
      league_name: 'Vinterligaen',
      round_id: '00000000-0000-4000-a000-000000000002',
      round_label: 'Runde 3',
    };

    it.each(['2026-11-06T22:59:00+00:00', '2026-11-06T22:59:00.123Z'])(
      'aksepterer frist som PostgREST og toISOString skriver den: %s',
      (closesAt) => {
        expect(parseNotificationPayload('league_round_closing', { ...base, closes_at: closesAt }).payload.closes_at).toBe(
          closesAt,
        );
      },
    );

    it('#2666: gamle rader uten simulatorfeltene parser fortsatt, og de nye feltene kommer med', () => {
      const closes_at = '2026-11-06T22:59:00Z';
      expect(parseNotificationPayload('league_round_open', { ...base, closes_at }).payload.is_simulator).toBeUndefined();
      const sim = parseNotificationPayload('league_round_open', {
        ...base,
        closes_at,
        is_simulator: true,
        course_name: 'St Andrews',
        tee_name: 'Gul',
      }).payload;
      expect([sim.is_simulator, sim.course_name, sim.tee_name]).toEqual([true, 'St Andrews', 'Gul']);
      expect(() => parseNotificationPayload('league_round_open', { ...base, closes_at, course_name: '' })).toThrow();
    });

    it('avviser en frist som ikke er et tidspunkt, og en payload uten liga', () => {
      expect(() => parseNotificationPayload('league_round_open', { ...base, closes_at: 'torsdag' })).toThrow();
      expect(() =>
        parseNotificationPayload('league_round_open', { ...base, league_id: undefined, closes_at: '2026-11-06T22:59:00Z' }),
      ).toThrow();
    });
  });

  describe('game_cancelled (#2481)', () => {
    const base = { game_name: 'Lørdagsrunden', tee_off_at: '2026-10-03T07:00:00+00:00' };

    it('godtar en avlysning med og uten hilsen, dato, bane og arrangør', () => {
      expect(parseNotificationPayload('game_cancelled', base).payload).toEqual(base);
      const full = {
        ...base,
        course_name: 'Byneset North',
        organizer_name: 'Jørgen',
        message: 'x'.repeat(300),
      };
      expect(parseNotificationPayload('game_cancelled', full).payload).toEqual(full);
      expect(parseNotificationPayload('game_cancelled', { ...base, tee_off_at: null }).payload.tee_off_at).toBeNull();
    });

    it('avviser en hilsen over 300 tegn, en tom hilsen og en dato som ikke er et tidspunkt', () => {
      expect(() => parseNotificationPayload('game_cancelled', { ...base, message: 'x'.repeat(301) })).toThrow();
      expect(() => parseNotificationPayload('game_cancelled', { ...base, message: '' })).toThrow();
      expect(() => parseNotificationPayload('game_cancelled', { ...base, tee_off_at: 'lørdag' })).toThrow();
      expect(() => parseNotificationPayload('game_cancelled', { tee_off_at: null })).toThrow();
    });
  });
});
