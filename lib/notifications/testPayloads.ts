import type { NotificationKind, NotificationPayload } from './types';

/**
 * One example payload per notification kind, for tests that must cover every
 * kind (#2201). The mapped type makes the compiler demand an entry for a new
 * kind. Fixed ids, the same shapes as `deeplink.test.ts`.
 */
export const TEST_GAME_ID = '11111111-1111-1111-1111-111111111111';
export const TEST_TOURNAMENT_ID = '22222222-2222-2222-2222-222222222222';
export const TEST_GROUP_ID = '33333333-3333-3333-3333-333333333333';
export const TEST_LEAGUE_ID = '55555555-5555-5555-5555-555555555555';
const TEST_ROUND_ID = '66666666-6666-6666-6666-666666666666';
export const TEST_COURSE_ID = '77777777-7777-7777-7777-777777777777';
const OTHER_ID = '44444444-4444-4444-4444-444444444444';
const SHORT_ID = 'abcd1234';

export const testPayloads: { [K in NotificationKind]: NotificationPayload<K> } = {
  invite: { game_id: TEST_GAME_ID, game_name: 'X', invited_by_name: 'Per' },
  peer_approval_request: { game_id: TEST_GAME_ID, game_name: 'X', submitter_name: 'Per' },
  scorecard_submitted: { game_id: TEST_GAME_ID, game_name: 'X', player_name: 'Per' },
  scorecard_approved: { game_id: TEST_GAME_ID, game_name: 'X', approver_name: 'Per' },
  scorecard_rejected: { game_id: TEST_GAME_ID, game_name: 'X', rejecter_name: 'Per' },
  scorecard_reopened: { game_id: TEST_GAME_ID, game_name: 'X', actor_name: 'Per' },
  game_finished: { game_id: TEST_GAME_ID, game_name: 'X' },
  game_reopened: { game_id: TEST_GAME_ID, game_name: 'X', actor_name: 'Per' },
  product_update: { source_id: OTHER_ID, title: 'Nytt', body: 'Tekst' },
  team_invite: {
    game_id: TEST_GAME_ID,
    game_short_id: SHORT_ID,
    game_name: 'X',
    team_name: 'Lag',
    invited_by_name: 'Per',
    request_id: OTHER_ID,
  },
  registration_request: { game_id: TEST_GAME_ID, game_name: 'X', requester_name: 'Per' },
  registration_approved: { game_id: TEST_GAME_ID, game_name: 'X' },
  registration_rejected: { game_id: TEST_GAME_ID, game_name: 'X' },
  registration_expired: { game_id: TEST_GAME_ID, game_name: 'X' },
  team_member_withdrew: {
    game_id: TEST_GAME_ID,
    game_short_id: SHORT_ID,
    game_name: 'X',
    withdrawn_player_name: 'Per',
  },
  deliver_reminder: { game_id: TEST_GAME_ID, game_name: 'X' },
  missing_score_reminder: { game_id: TEST_GAME_ID, game_name: 'X', holes: [10, 11] },
  all_scorecards_delivered: { game_id: TEST_GAME_ID, game_name: 'X' },
  game_stale_reminder: { game_id: TEST_GAME_ID, game_name: 'X' },
  organizer_evening_status: {
    game_id: TEST_GAME_ID,
    game_name: 'X',
    tee_off_at: '2026-11-21T08:00:00.000Z',
    confirmed: 7,
    total: 8,
    unanswered_names: ['Kari'],
    unanswered_more: 0,
  },
  player_evening_reminder: {
    game_id: TEST_GAME_ID,
    game_name: 'X',
    tee_off_at: '2026-11-21T08:00:00.000Z',
    timezone: 'Europe/Oslo',
    course_name: 'Bane',
    tee_name: 'Gul',
    flight_number: 1,
    flight_mates: ['Kari'],
    flight_mates_more: 0,
  },
  league_round_open: {
    league_id: TEST_LEAGUE_ID,
    league_name: 'Liga',
    round_id: TEST_ROUND_ID,
    round_label: 'Runde 3',
    closes_at: '2026-11-06T22:59:00.000Z',
  },
  league_round_closing: {
    league_id: TEST_LEAGUE_ID,
    league_name: 'Liga',
    round_id: TEST_ROUND_ID,
    round_label: 'Runde 3',
    closes_at: '2026-11-06T22:59:00.000Z',
  },
  league_survey: {
    league_id: TEST_LEAGUE_ID,
    league_name: 'Liga',
    closes_at: '2027-04-11T21:59:59.000Z',
    reminder: false,
  },
  league_marker_request: {
    league_id: TEST_LEAGUE_ID,
    league_name: 'Liga',
    game_id: TEST_GAME_ID,
    player_id: TEST_GAME_ID,
    player_name: 'Per',
  },
  cup_finished: { tournament_id: TEST_TOURNAMENT_ID, tournament_name: 'Cup' },
  cup_started: { tournament_id: TEST_TOURNAMENT_ID, tournament_name: 'Cup' },
  cup_signup: {
    tournament_id: TEST_TOURNAMENT_ID,
    tournament_name: 'Cup',
    group_id: TEST_GROUP_ID,
    participant_name: 'Per',
    action: 'joined',
  },
  cup_lineup_revealed: {
    tournament_id: TEST_TOURNAMENT_ID,
    tournament_name: 'Cup',
    session_format: 'Foursome',
    match_count: 4,
  },
  club_join_request: { group_id: TEST_GROUP_ID, group_name: 'Klubb', requester_name: 'Per' },
  club_role_changed: { group_id: TEST_GROUP_ID, group_name: 'Klubb', new_role: 'admin' },
  friend_request: { actor_id: OTHER_ID, actor_name: 'Per' },
  friend_accepted: { actor_id: OTHER_ID, actor_name: 'Per', via: 'accept' },
  player_added: { game_id: TEST_GAME_ID, game_name: 'X', added_by_name: 'Per' },
  game_started: { game_id: TEST_GAME_ID, game_name: 'X' },
  game_moved: {
    game_id: TEST_GAME_ID,
    game_name: 'X',
    tee_off_at: '2026-10-04T07:00:00.000Z',
    course_changed: false,
    moved_by_name: 'Per',
  },
  tee_time_changed: {
    game_id: TEST_GAME_ID,
    game_name: 'X',
    tee_off_at: '2026-10-04T07:10:00.000Z',
  },
  auto_start_blocked: { game_id: TEST_GAME_ID, game_name: 'X', reason: 'pending_players' },
  achievement_unlocked: {
    game_id: TEST_GAME_ID,
    game_name: 'X',
    moments: [{ kind: 'eagle', count: 1 }],
  },
  idea_built: { submission_id: OTHER_ID },
  kavalkade_open: { year: 2026 },
  payment_reminder: {
    game_id: TEST_GAME_ID,
    game_name: 'X',
    entry_fee_kr: 200,
    payment_link: null,
  },
  game_cancelled: {
    game_name: 'X',
    tee_off_at: '2026-10-03T07:00:00.000Z',
    course_name: 'Bane',
    organizer_name: 'Per',
    message: 'Banen er stengt.',
  },
  friend_achievement: {
    game_id: TEST_GAME_ID,
    player_id: OTHER_ID,
    player_name: 'Per',
    course_name: 'Bane',
    league_id: null,
    moments: [{ kind: 'eagle', hole_number: 4 }],
  },
  course_change_proposed: {
    proposal_id: OTHER_ID,
    course_id: TEST_COURSE_ID,
    course_name: 'Bane',
    requester_id: OTHER_ID,
    requester_name: 'Per',
    changes: [{ kind: 'par', hole: 7, gender: 'mens', from: 4, to: 5 }],
    more_changes: 0,
    finished_rounds: 0,
  },
  course_change_decided: {
    course_id: TEST_COURSE_ID,
    course_name: 'Bane',
    course_slug: 'bane',
    outcome: 'approved',
  },
  rare_shot_shared: {
    player_id: OTHER_ID,
    player_name: 'Per H.',
    course_name: 'Bane',
    moments: [{ kind: 'hole_in_one', hole_number: 7 }],
  },
};
