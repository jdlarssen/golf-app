import { describe, it, expect } from 'vitest';
import { appOnlyDestination, notificationDestination } from './deeplink';
import type { NotificationKind, NotificationPayload } from './types';

function n<K extends NotificationKind>(kind: K, payload: NotificationPayload<K>) {
  return { kind, payload };
}

const GAME = '11111111-1111-1111-1111-111111111111';
const TOURNAMENT = '22222222-2222-2222-2222-222222222222';
const GROUP = '33333333-3333-3333-3333-333333333333';

describe('notificationDestination', () => {
  it('#2268: the missing-score reminder lands on the first hole without a score', () => {
    expect(
      notificationDestination(
        n('missing_score_reminder', { game_id: GAME, game_name: 'X', holes: [10, 11] }),
      ),
    ).toBe(`/games/${GAME}/holes/10`);
  });

  it('#2203: the organiser lands on pages every organiser can open, not the admin desk', () => {
    expect(
      notificationDestination(
        n('scorecard_submitted', { game_id: GAME, game_name: 'X', player_name: 'Per' }),
      ),
    ).toBe(`/games/${GAME}`);
    expect(
      notificationDestination(n('all_scorecards_delivered', { game_id: GAME, game_name: 'X' })),
    ).toBe(`/games/${GAME}/avslutt`);
    expect(
      notificationDestination(n('game_stale_reminder', { game_id: GAME, game_name: 'X' })),
    ).toBe(`/games/${GAME}/avslutt`);
  });

  it('#2483: the evening status opens «Klar for i morgen?» under /admin, on the web', () => {
    expect(
      notificationDestination(
        n('organizer_evening_status', {
          game_id: GAME,
          game_name: 'X',
          tee_off_at: '2026-11-21T08:00:00.000Z',
          confirmed: 7,
          total: 8,
          unanswered_names: ['Kari'],
          unanswered_more: 0,
        }),
      ),
    ).toBe(`/admin/games/${GAME}/i-morgen`);
  });

  it('#2450: the players\' reminder the evening before opens the round', () => {
    expect(
      notificationDestination(
        n('player_evening_reminder', {
          game_id: GAME,
          game_name: 'X',
          tee_off_at: '2026-11-21T08:00:00.000Z',
          timezone: 'Europe/Oslo',
          course_name: 'Bane',
          tee_name: 'Gul',
          flight_number: 1,
          flight_mates: ['Kari'],
          flight_mates_more: 0,
        }),
      ),
    ).toBe(`/games/${GAME}`);
  });

  it('#2638: both league round messages land on the league page', () => {
    const LEAGUE = '55555555-5555-5555-5555-555555555555';
    const payload = {
      league_id: LEAGUE,
      league_name: 'Vinterligaen',
      round_id: GAME,
      round_label: 'Runde 3',
      closes_at: '2026-11-06T22:59:00.000Z',
    };
    expect(notificationDestination(n('league_round_open', payload))).toBe(`/liga/${LEAGUE}`);
    expect(notificationDestination(n('league_round_closing', payload))).toBe(`/liga/${LEAGUE}`);
  });

  it('#2666: in a simulator league both messages open the round start page; an older row keeps the league page', () => {
    const LEAGUE = '55555555-5555-5555-5555-555555555555';
    const payload = {
      league_id: LEAGUE,
      league_name: 'Vinterligaen',
      round_id: GAME,
      round_label: 'Runde 5',
      closes_at: '2026-11-06T22:59:00.000Z',
    };
    const sim = { ...payload, is_simulator: true, course_name: 'St Andrews', tee_name: 'Gul' };
    expect(notificationDestination(n('league_round_open', sim))).toBe(`/liga/${LEAGUE}/runde/${GAME}/spill`);
    expect(notificationDestination(n('league_round_closing', sim))).toBe(`/liga/${LEAGUE}/runde/${GAME}/spill`);
    expect(notificationDestination(n('league_round_open', { ...payload, is_simulator: false }))).toBe(`/liga/${LEAGUE}`);
  });

  it('maps game-anchored kinds to their game route', () => {
    expect(
      notificationDestination(
        n('invite', { game_id: GAME, game_name: 'X', invited_by_name: 'Per' }),
      ),
    ).toBe(`/games/${GAME}`);
    expect(
      notificationDestination(
        n('player_added', { game_id: GAME, game_name: 'X', added_by_name: 'Per' }),
      ),
    ).toBe(`/games/${GAME}`);
    expect(
      notificationDestination(
        n('scorecard_rejected', {
          game_id: GAME,
          game_name: 'X',
          rejecter_name: 'Per',
        }),
      ),
    ).toBe(`/games/${GAME}`);
    expect(
      notificationDestination(
        n('game_finished', { game_id: GAME, game_name: 'X' }),
      ),
    ).toBe(`/games/${GAME}/leaderboard`);
  });

  it('#2480: a moved round opens the game page, where the new tee-off shows', () => {
    expect(
      notificationDestination(
        n('game_moved', {
          game_id: GAME,
          game_name: 'X',
          tee_off_at: '2026-10-04T07:00:00.000Z',
          course_changed: false,
          moved_by_name: null,
        }),
      ),
    ).toBe(`/games/${GAME}`);
  });

  it('#1363: both reopen kinds land on game home, not the leaderboard or /submit', () => {
    // Spill-hjem er der hullene rettes og den nye statusen vises. game_reopened
    // må IKKE arve game_finished sin /leaderboard-rute — resultatlista er
    // nettopp det som forsvant ved gjenåpningen.
    expect(
      notificationDestination(
        n('scorecard_reopened', {
          game_id: GAME,
          game_name: 'X',
          actor_name: 'Jørgen',
        }),
      ),
    ).toBe(`/games/${GAME}`);
    expect(
      notificationDestination(
        n('game_reopened', { game_id: GAME, game_name: 'X' }),
      ),
    ).toBe(`/games/${GAME}`);
  });

  it('maps registration_request to the admin signups route', () => {
    expect(
      notificationDestination(
        n('registration_request', {
          game_id: GAME,
          game_name: 'X',
          requester_name: 'Per',
        }),
      ),
    ).toBe(`/admin/games/${GAME}/signups`);
  });

  it('maps cup and club kinds to their routes', () => {
    expect(
      notificationDestination(
        n('cup_finished', { tournament_id: TOURNAMENT, tournament_name: 'C' }),
      ),
    ).toBe(`/cup/${TOURNAMENT}/resultater`);
    // cup_started skal derimot lande på cup-siden (kampene) — issue #1499
    // krever eksplisitt at den IKKE flyttes til resultatsiden.
    expect(
      notificationDestination(
        n('cup_started', { tournament_id: TOURNAMENT, tournament_name: 'C' }),
      ),
    ).toBe(`/cup/${TOURNAMENT}`);
    expect(
      notificationDestination(
        n('club_join_request', {
          group_id: GROUP,
          group_name: 'K',
          requester_name: 'Per',
        }),
      ),
    ).toBe(`/klubber/${GROUP}/administrer`);
    // #2326: a role change still opens the club page itself.
    expect(
      notificationDestination(
        n('club_role_changed', {
          group_id: GROUP,
          group_name: 'K',
          new_role: 'admin',
        }),
      ),
    ).toBe(`/klubber/${GROUP}`);
  });

  it('#1490: cup_signup lands in the Spillere room, in the chrome the cup belongs to', () => {
    // Skaperen skal se lista der den faktisk redigeres. Personlig cup → admin-
    // rommet; klubb-cup → klubb-chromen (samme rom, annen ramme).
    expect(
      notificationDestination(
        n('cup_signup', {
          tournament_id: TOURNAMENT,
          tournament_name: 'C',
          group_id: null,
          participant_name: 'Per',
          action: 'joined',
        }),
      ),
    ).toBe(`/admin/cup/${TOURNAMENT}/spillere`);
    expect(
      notificationDestination(
        n('cup_signup', {
          tournament_id: TOURNAMENT,
          tournament_name: 'C',
          group_id: GROUP,
          participant_name: 'Per',
          action: 'left',
        }),
      ),
    ).toBe(`/klubber/${GROUP}/cup/${TOURNAMENT}/spillere`);
  });

  it('maps achievement_unlocked to the personal stats hub (badge wall, #947)', () => {
    expect(
      notificationDestination(
        n('achievement_unlocked', {
          game_id: GAME,
          game_name: 'X',
          moments: [{ kind: 'eagle', count: 1 }],
        }),
      ),
    ).toBe('/profile/historikk');
  });

  // #3104 B6: the admin opens the course's edit page, the player the course.
  it('maps the course proposal to the edit page and the answer to the course page', () => {
    const COURSE = '77777777-7777-4777-8777-777777777777';
    expect(
      notificationDestination(
        n('course_change_proposed', {
          proposal_id: GAME,
          course_id: COURSE,
          course_name: 'Losby',
          requester_id: null,
          requester_name: null,
          changes: [],
          more_changes: 0,
          finished_rounds: 0,
        }),
      ),
    ).toBe(`/admin/courses/${COURSE}/edit`);
    expect(
      notificationDestination(
        n('course_change_decided', { course_id: COURSE, course_name: 'Losby', course_slug: 'losby', outcome: 'approved' }),
      ),
    ).toBe(`/opprett-spill?bane=${COURSE}`);
  });

  it('maps league_survey to the questionnaire, the reminder too (#3044)', () => {
    const LEAGUE = '55555555-5555-5555-5555-555555555555';
    const payload = { league_id: LEAGUE, league_name: 'Vinterligaen', closes_at: '2027-04-11T21:59:59Z', reminder: false };
    for (const reminder of [false, true]) {
      expect(notificationDestination(n('league_survey', { ...payload, reminder }))).toBe(`/liga/${LEAGUE}/sporreskjema`);
    }
  });

  // #3043: «Kavalkaden er klar» opens the year's Kavalkade, on the web and in the app.
  it('maps kavalkade_open to the Kavalkade for its year', () => {
    expect(notificationDestination(n('kavalkade_open', { year: 2026 }))).toBe('/kavalkade/2026');
  });

  // #2800: the recipient was not in the game, so never /games/{id} (RLS, #1542).
  it('maps friend_achievement to Venner, or to the league for a league round', () => {
    const payload = {
      game_id: GAME,
      player_id: GAME,
      player_name: 'Ola',
      course_name: 'Bogstad',
      league_id: null,
      moments: [{ kind: 'eagle' as const, hole_number: 4 }],
    };
    expect(notificationDestination(n('friend_achievement', payload))).toBe('/profile/venner');
    expect(notificationDestination(n('friend_achievement', { ...payload, league_id: GAME }))).toBe(
      `/liga/${GAME}`,
    );
  });

  // #2894: the web has no Æreslista, the app has; nothing else is app-only.
  it('rare_shot_shared: no page on the web, Æreslista in the app', () => {
    const notice = n('rare_shot_shared', {
      player_id: GAME,
      player_name: 'Ola N.',
      course_name: 'Bogstad',
      moments: [{ kind: 'hole_in_one' as const, hole_number: 7 }],
    });
    expect(notificationDestination(notice)).toBeNull();
    expect(appOnlyDestination(notice)).toBe('/aeresliste');
    expect(appOnlyDestination(n('game_finished', { game_id: GAME, game_name: 'X' }))).toBeNull();
  });

  it('returns null for product_update — its link is reached via the card CTA, not a whole-card tap', () => {
    // A product_update with a long body used to whole-card-navigate to the
    // link, so tapping to read more threw you out to the link before you could
    // finish reading. Navigation now lives on a dedicated CTA button in the
    // card (mirroring the home banner); the card tap only marks-as-read.
    expect(
      notificationDestination(
        n('product_update', {
          source_id: GAME,
          title: 'T',
          body: 'B',
          link: '/spillformater/wolf',
          cta_label: 'Se Wolf',
        }),
      ),
    ).toBeNull();
  });

  it('#2568: idea_built goes to the link the admin chose, nowhere without one', () => {
    expect(
      notificationDestination(
        n('idea_built', { submission_id: GAME, summary: 'Ryder Cup', link: '/cup' }),
      ),
    ).toBe('/cup');
    expect(
      notificationDestination(n('idea_built', { submission_id: GAME, summary: 'Ryder Cup' })),
    ).toBeNull();
  });

  it('returns null for notifications with no real destination (would self-link to /innboks)', () => {
    // product_update without a link used to fall back to /innboks (self).
    expect(
      notificationDestination(
        n('product_update', { source_id: GAME, title: 'T', body: 'B' }),
      ),
    ).toBeNull();
    // registration_rejected used to return /innboks (self).
    expect(
      notificationDestination(
        n('registration_rejected', { game_id: GAME, game_name: 'X' }),
      ),
    ).toBeNull();
    // registration_expired (#1055): applicant never joined game_players, so
    // /games/[id] would 404 for them — no real destination either.
    expect(
      notificationDestination(
        n('registration_expired', { game_id: GAME, game_name: 'X' }),
      ),
    ).toBeNull();
    // game_cancelled (#2481): the game is deleted before the notice is read.
    expect(
      notificationDestination(n('game_cancelled', { game_name: 'X', tee_off_at: null })),
    ).toBeNull();
  });
});
