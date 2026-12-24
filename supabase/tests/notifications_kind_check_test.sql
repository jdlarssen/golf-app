-- supabase/tests/notifications_kind_check_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- CHECK integration test: notifications.kind (migrations 0203, #2268, and
-- 0204, #2203).
--
-- The organiser's «Påminn» on a skipped-hole row writes a notification of kind
-- 'missing_score_reminder' (0203). The organiser's «Alle har levert» and the
-- stale-round reminder write 'all_scorecards_delivered' and
-- 'game_stale_reminder' (0204). The league round's two messages write
-- 'league_round_open' and 'league_round_closing' (0217, #2638). The marker's
-- request in a simulator league writes 'league_marker_request' (0220, #2661).
-- A round moved to a new day or time writes 'game_moved' (0226, #2480).
-- «Avlys og si fra» writes 'game_cancelled' (0227, #2481). A gross eagle,
-- albatross or hole-in-one told to friends or the league writes
-- 'friend_achievement' (0234, #2800). The organiser's status the evening
-- before a scheduled round writes 'organizer_evening_status' (0241, #2483).
-- A player whose own start time moved writes 'tee_time_changed' (0243, #2451).
-- «Kavalkaden er klar» writes 'kavalkade_open' (0260, #3043), once per player
-- and year: the unique index notifications_kavalkade_open_once refuses a
-- second row (23505), so two runs of the sweep never send twice.
-- A gross hole-in-one or albatross told to everyone in Tørny writes
-- 'rare_shot_shared' (0267, #2894). The players' reminder the evening before a
-- scheduled round writes 'player_evening_reminder' (0271, #2450). The
-- questionnaire to a league's players writes 'league_survey' (0277, #3044).
-- Before their
-- migration the CHECK refused them, and `notify` only logged the failure: no
-- inbox row, no push, no mail.
--
--   ALLOWED:
--     1. kind = 'missing_score_reminder'   → lives
--     2. (sanity) the row is there
--     3. kind = 'deliver_reminder'         → lives (the list kept its old kinds)
--     4. kind = 'all_scorecards_delivered' → lives
--     5. kind = 'game_stale_reminder'      → lives
--     6. kind = 'league_round_open'        → lives
--     7. kind = 'league_round_closing'     → lives
--     8. kind = 'league_marker_request'    → lives
--     9. kind = 'game_moved'               → lives
--    10. kind = 'game_cancelled'           → lives
--    11. kind = 'friend_achievement'       → lives
--    12. kind = 'organizer_evening_status' → lives
--    13. kind = 'tee_time_changed'         → lives
--    14. kind = 'kavalkade_open'           → lives
--    15. kavalkade_open, another year      → lives
--    16. kind = 'rare_shot_shared'         → lives
--    17. kind = 'player_evening_reminder'  → lives
--    18. kind = 'league_survey'            → lives
--   FORBIDDEN:
--    19. kavalkade_open, same player and year again → 23505 (unique_violation)
--    20. kind = 'not_a_kind'               → 23514 (check_violation)
--   THE WHOLE LIST:
--    21. the CHECK holds exactly these 47 kinds, so a migration that re-adds
--        it can not drop an older kind on the way (0267, #2894; 0271, #2450; 0277)
--
-- Inserts run as the service role, the only role that writes notifications
-- (there is no insert policy). The insert and the check are separate
-- statements (#1910). See supabase/tests/README.md for how to run.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(21);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'missing_score_reminder',
             jsonb_build_object('game_id', torny_rls.game_id(), 'game_name', 'Testrunden', 'holes', jsonb_build_array(10))) $$,
  'a missing_score_reminder notification can be inserted'
);

select is(
  (select count(*)::int from public.notifications
    where user_id = torny_rls.active_id() and kind = 'missing_score_reminder'),
  1,
  'the missing_score_reminder row is stored'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'deliver_reminder',
             jsonb_build_object('game_id', torny_rls.game_id(), 'game_name', 'Testrunden')) $$,
  'deliver_reminder is still allowed (the re-added list kept the old kinds)'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'all_scorecards_delivered',
             jsonb_build_object('game_id', torny_rls.game_id(), 'game_name', 'Testrunden')) $$,
  'an all_scorecards_delivered notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'game_stale_reminder',
             jsonb_build_object('game_id', torny_rls.game_id(), 'game_name', 'Testrunden')) $$,
  'a game_stale_reminder notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'league_round_open',
             jsonb_build_object('league_id', torny_rls.game_id(), 'league_name', 'Vinterligaen',
                                'round_id', torny_rls.game_id(), 'round_label', 'Runde 3',
                                'closes_at', '2026-11-06T22:59:00Z')) $$,
  'a league_round_open notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'league_round_closing',
             jsonb_build_object('league_id', torny_rls.game_id(), 'league_name', 'Vinterligaen',
                                'round_id', torny_rls.game_id(), 'round_label', 'Runde 3',
                                'closes_at', '2026-11-06T22:59:00Z')) $$,
  'a league_round_closing notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'league_marker_request',
             jsonb_build_object('league_id', torny_rls.game_id(), 'league_name', 'Vinterligaen',
                                'game_id', torny_rls.game_id(), 'player_id', torny_rls.flightmate_id(),
                                'player_name', 'Anders')) $$,
  'a league_marker_request notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'game_moved',
             jsonb_build_object('game_id', torny_rls.game_id(), 'game_name', 'Lørdagsrunden',
                                'tee_off_at', '2026-10-04T07:00:00.000Z',
                                'course_changed', false, 'moved_by_name', 'Jørgen')) $$,
  'a game_moved notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'game_cancelled',
             jsonb_build_object('game_name', 'Testrunden', 'tee_off_at', '2026-10-03T07:00:00Z',
                                'organizer_name', 'Jørgen', 'message', 'Banen er stengt.')) $$,
  'a game_cancelled notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'friend_achievement',
             jsonb_build_object('game_id', torny_rls.game_id(), 'player_id', torny_rls.flightmate_id(),
                                'player_name', 'Anders', 'course_name', 'Bogstad', 'league_id', null,
                                'moments', jsonb_build_array(jsonb_build_object('kind', 'eagle', 'hole_number', 4)))) $$,
  'a friend_achievement notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'organizer_evening_status',
             jsonb_build_object('game_id', torny_rls.game_id(), 'game_name', 'Lørdagsrunden',
                                'tee_off_at', '2026-10-03T07:00:00Z', 'confirmed', 7, 'total', 8,
                                'unanswered_names', jsonb_build_array('Kari'), 'unanswered_more', 0)) $$,
  'an organizer_evening_status notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'tee_time_changed',
             jsonb_build_object('game_id', torny_rls.game_id(), 'game_name', 'Lørdagsrunden',
                                'tee_off_at', '2026-10-03T07:10:00.000Z')) $$,
  'a tee_time_changed notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'kavalkade_open', jsonb_build_object('year', 2026)) $$,
  'a kavalkade_open notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'kavalkade_open', jsonb_build_object('year', 2027)) $$,
  'the same player gets the next year''s kavalkade_open'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'rare_shot_shared',
             jsonb_build_object('player_id', torny_rls.flightmate_id(), 'player_name', 'Anders L.',
                                'course_name', 'Bogstad',
                                'moments', jsonb_build_array(jsonb_build_object('kind', 'hole_in_one', 'hole_number', 7)))) $$,
  'a rare_shot_shared notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'player_evening_reminder',
             jsonb_build_object('game_id', torny_rls.game_id(), 'game_name', 'Lørdagsrunden',
                                'tee_off_at', '2026-10-03T07:00:00.000Z', 'timezone', 'Europe/Oslo',
                                'course_name', 'Byneset North', 'tee_name', 'Gul', 'flight_number', 1,
                                'flight_mates', jsonb_build_array('Marte', 'Jonas', 'Anders'),
                                'flight_mates_more', 0)) $$,
  'a player_evening_reminder notification can be inserted'
);

select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'league_survey',
             jsonb_build_object('league_id', torny_rls.game_id(), 'league_name', 'Vinterligaen',
                                'closes_at', '2027-04-11T21:59:00Z', 'reminder', false)) $$,
  'a league_survey notification can be inserted'
);

select throws_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'kavalkade_open', jsonb_build_object('year', 2026)) $$,
  '23505',
  null,
  'a second kavalkade_open for the same player and year is refused'
);

select throws_ok(
  $$ insert into public.notifications (user_id, kind, payload)
     values (torny_rls.active_id(), 'not_a_kind', '{}'::jsonb) $$,
  '23514',
  null,
  'an unknown kind is refused by notifications_kind_check'
);

select set_eq(
  $$ select (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''::text', 'g'))[1]
       from pg_constraint c
      where c.conname = 'notifications_kind_check'
        and c.conrelid = 'public.notifications'::regclass $$,
  array[
    'invite',
    'peer_approval_request',
    'scorecard_submitted',
    'scorecard_approved',
    'scorecard_rejected',
    'scorecard_reopened',
    'game_finished',
    'game_reopened',
    'product_update',
    'team_invite',
    'registration_request',
    'registration_approved',
    'registration_rejected',
    'registration_expired',
    'team_member_withdrew',
    'deliver_reminder',
    'cup_finished',
    'cup_started',
    'club_join_request',
    'club_role_changed',
    'friend_request',
    'friend_accepted',
    'player_added',
    'game_started',
    'auto_start_blocked',
    'achievement_unlocked',
    'idea_built',
    'payment_reminder',
    'cup_signup',
    'cup_lineup_revealed',
    'missing_score_reminder',
    'all_scorecards_delivered',
    'game_stale_reminder',
    'league_round_open',
    'league_round_closing',
    'league_marker_request',
    'game_moved',
    'game_cancelled',
    'friend_achievement',
    'organizer_evening_status',
    'tee_time_changed',
    'kavalkade_open',
    'course_change_proposed',
    'course_change_decided',
    'rare_shot_shared',
    'player_evening_reminder',
    'league_survey'
  ],
  'notifications_kind_check holds every kind, old and new'
);

select * from finish();

rollback;
