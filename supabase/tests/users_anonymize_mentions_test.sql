-- supabase/tests/users_anonymize_mentions_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Integration test: account deletion removes the person from OTHER people's
-- rows (migration 0253, scrub_user_mentions).
--
-- anonymize_user scrubs the users row and deletes the person's own rows. The
-- name was also stored as text in rows that belong to someone else. This suite
-- seeds one of each and runs both deletion paths:
--
--   anonymize_user (an account with game history):
--     1. a name key with an id next to it is replaced, matched on the id
--        (the stored name is an older one)
--     2. a name key without an id is replaced, matched on the text
--        (name + «nickname»)
--     3. a nickname-only value is replaced
--     4. the sign-up message goes with the name
--     5. a namesake with ANOTHER id next to the name is left alone
--     6. another person who shares the last name is left alone
--     7. game_name is never touched, also when it holds the person's name
--     8. the first name leaves the organiser's evening status and is counted
--     9. the round report that names the person is removed (genitive forms)
--    10. its first lines leave the «round finished» notice
--    11. a round report that does not name the person stays
--    12. the name snapshot in the audit log is replaced
--    13. another player's Kavalkade that holds the person is deleted
--    14. a Kavalkade that does not hold the person stays
--    15. the invitations the account sent are deleted
--    16. the recipient's own notifications about someone else are unchanged
--    17. a second call is a no-op and does not raise
--    18. a name stored in capitals with other punctuation is still found
--    19. the organiser's own words in a cancellation notice go with the name
--    20. a report where the name is only the START of another word stays
--        («Pettersen», «Åttafjell»)
--    21. the first name leaves the flight mates of the players' reminder the
--        evening before and is counted (0271, #2450)
--
--   hard delete (auth.users cascade, an account that never played):
--    22. the delete succeeds
--    23. the name is replaced in other people's notifications
--
--   hard delete of a guest (a host typed the name):
--    24. the delete succeeds
--    25. a namesake's notice without an id is left alone
--    26. a notice with the guest's id next to the name is replaced
--
--   hard delete of an account that never completed its profile:
--    27. the delete succeeds
--    28. its masked address is replaced in other people's notifications
--
--   EXECUTE:
--    29. authenticated cannot call scrub_user_mentions
--
-- See supabase/tests/README.md for how to run.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(29);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

-- The person who deletes the account: «Petter Åttesen», nickname «Åtta».
update public.users set name = 'Petter Åttesen', nickname = 'Åtta'
 where id = torny_rls.active_id();
-- The hard-delete person: never on a roster, with a completed profile.
update public.users set name = 'Hanna Hardslett', profile_completed_at = now()
 where id = torny_rls.outsider_id();

-- A guest a host typed in with the name of a real player («Kari Åttesen»).
insert into auth.users (id, instance_id, aud, role, email)
  values ('00000000-0000-4000-a000-0000000000d9', '00000000-0000-0000-0000-000000000000'::uuid,
          'authenticated', 'authenticated', 'mentions-guest@example.test');
insert into public.users (id, email, name, is_guest, guest_created_by)
  values ('00000000-0000-4000-a000-0000000000d9', 'mentions-guest@example.test', 'Kari Åttesen',
          true, torny_rls.admin_id())
  on conflict (id) do update
    set name = excluded.name, is_guest = excluded.is_guest, guest_created_by = excluded.guest_created_by;

-- An account that never completed its profile: no name, so others saw the
-- masked address («ab•••@example.test») in its request to join a club.
insert into auth.users (id, instance_id, aud, role, email)
  values ('00000000-0000-4000-a000-0000000000d8', '00000000-0000-0000-0000-000000000000'::uuid,
          'authenticated', 'authenticated', 'ab-mentions@example.test');

-- A second round the person did NOT play, with its own report.
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, started_at, round_report)
  values ('00000000-0000-4000-a000-0000000000a9', 'Other round', torny_rls.course_id(),
          torny_rls.tee_box_id(), 'active', 'solo_strokeplay', torny_rls.admin_id(), now(),
          'Petter Åttesen var ikke med her.');
-- Genitive forms only: «Petters», «Åttas».
update public.games
   set round_report = 'Petters birdie på første ga tonen. Ingen tok igjen «Åttas» forsprang.'
 where id = torny_rls.game_id();

-- A third round the person DID play. Its report holds the first name and the
-- nickname only as the start of other words.
insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, started_at, round_report)
  values ('00000000-0000-4000-a000-0000000000a8', 'Third round', torny_rls.course_id(),
          torny_rls.tee_box_id(), 'active', 'solo_strokeplay', torny_rls.admin_id(), now(),
          'Pettersen og Åttafjell spilte jevnt hele veien.');
insert into public.game_players (game_id, user_id, team_number, flight_number)
  values ('00000000-0000-4000-a000-0000000000a8', torny_rls.active_id(), 1, 1);

-- Notifications in the flight-mate's inbox. `tag` names the row for the asserts.
insert into public.notifications (user_id, kind, payload) values
  (torny_rls.flightmate_id(), 'scorecard_submitted', jsonb_build_object(
     'tag', 'by-id', 'game_id', torny_rls.game_id(), 'game_name', 'G',
     'player_name', 'Et Eldre Navn', 'player_id', torny_rls.active_id())),
  (torny_rls.flightmate_id(), 'invite', jsonb_build_object(
     'tag', 'by-text', 'game_id', torny_rls.game_id(), 'game_name', 'G',
     'invited_by_name', 'Petter Åttesen «Åtta»')),
  (torny_rls.flightmate_id(), 'player_added', jsonb_build_object(
     'tag', 'nickname', 'game_id', torny_rls.game_id(), 'game_name', 'G',
     'added_by_name', 'Åtta')),
  (torny_rls.flightmate_id(), 'registration_request', jsonb_build_object(
     'tag', 'message', 'game_id', torny_rls.game_id(), 'game_name', 'G',
     'requester_name', 'Petter Åttesen', 'message', 'Hilsen Petter')),
  (torny_rls.flightmate_id(), 'scorecard_submitted', jsonb_build_object(
     'tag', 'namesake', 'game_id', torny_rls.game_id(), 'game_name', 'G',
     'player_name', 'Petter Åttesen', 'player_id', torny_rls.submitted_id())),
  (torny_rls.flightmate_id(), 'scorecard_approved', jsonb_build_object(
     'tag', 'relative', 'game_id', torny_rls.game_id(), 'game_name', 'Petter Åttesen Open',
     'approver_name', 'Kari Åttesen')),
  (torny_rls.flightmate_id(), 'organizer_evening_status', jsonb_build_object(
     'tag', 'evening', 'game_id', torny_rls.game_id(), 'game_name', 'G',
     'tee_off_at', now(), 'confirmed', 1, 'total', 3,
     'unanswered_names', jsonb_build_array('Petter', 'Kari'), 'unanswered_more', 0)),
  (torny_rls.flightmate_id(), 'player_evening_reminder', jsonb_build_object(
     'tag', 'reminder', 'game_id', torny_rls.game_id(), 'game_name', 'G',
     'tee_off_at', now(), 'course_name', 'C', 'tee_name', null, 'flight_number', 1,
     'flight_mates', jsonb_build_array('Kari', 'Petter'), 'flight_mates_more', 1)),
  (torny_rls.flightmate_id(), 'game_finished', jsonb_build_object(
     'tag', 'report-start', 'game_id', torny_rls.game_id(), 'game_name', 'G',
     'report_start', 'Petter Åttesen åpnet med birdie.')),
  (torny_rls.flightmate_id(), 'club_join_request', jsonb_build_object(
     'tag', 'hard', 'group_id', torny_rls.group_id(), 'group_name', 'K',
     'requester_name', 'Hanna Hardslett')),
  (torny_rls.flightmate_id(), 'scorecard_approved', jsonb_build_object(
     'tag', 'capitals', 'game_id', torny_rls.game_id(), 'game_name', 'G',
     'approver_name', 'PETTER  Åttesen, "Åtta"')),
  (torny_rls.flightmate_id(), 'game_cancelled', jsonb_build_object(
     'tag', 'cancelled', 'game_name', 'G', 'tee_off_at', null,
     'organizer_name', 'Petter Åttesen', 'message', 'Beklager, hilsen Petter')),
  (torny_rls.flightmate_id(), 'friend_request', jsonb_build_object(
     'tag', 'guest-id', 'actor_id', '00000000-0000-4000-a000-0000000000d9',
     'actor_name', 'Kari Åttesen')),
  (torny_rls.flightmate_id(), 'club_join_request', jsonb_build_object(
     'tag', 'masked', 'group_id', torny_rls.group_id(), 'group_name', 'K',
     'requester_name', 'ab•••@example.test'));

insert into public.admin_audit_log (actor_user_id, actor_name, event_type, target_type, target_id, payload)
  values (torny_rls.active_id(), 'Petter Åttesen', 'game.reopened', 'game', torny_rls.game_id(), '{}'::jsonb);

insert into public.kavalkades (user_id, year, facts, narrative) values
  (torny_rls.flightmate_id(), 2026,
   jsonb_build_object('rival', jsonb_build_object('userId', torny_rls.active_id(), 'name', 'Petter Å.')),
   'Du og Petter møttes fem ganger.'),
  (torny_rls.submitted_id(), 2026, '{"rounds": 3}'::jsonb, 'Et golfår.');

insert into public.invitations (email, token, invited_by, expires_at) values
  ('mentions-sent@example.test', 'mentions-test-sent', torny_rls.active_id(), now() + interval '7 days');

create temporary table mentions_before as
  select id, payload from public.notifications
   where user_id = torny_rls.flightmate_id() and payload->>'tag' in ('namesake', 'relative');
grant select on mentions_before to public;

create or replace function pg_temp.note(p_tag text) returns jsonb
  language sql stable as $$
    select payload from public.notifications
     where user_id = torny_rls.flightmate_id() and payload->>'tag' = p_tag
  $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- anonymize_user
-- ═════════════════════════════════════════════════════════════════════════════
select public.anonymize_user(torny_rls.active_id());

select is(pg_temp.note('by-id')->>'player_name', 'Slettet bruker',
  'a name with the person''s id next to it is replaced, whatever the stored text');

select is(pg_temp.note('by-text')->>'invited_by_name', 'Slettet bruker',
  'a name without an id is replaced when the text is the person (name + «nickname»)');

select is(pg_temp.note('nickname')->>'added_by_name', 'Slettet bruker',
  'a value that is only the nickname is replaced');

select ok(
  pg_temp.note('message')->>'requester_name' = 'Slettet bruker'
    and not pg_temp.note('message') ? 'message',
  'the sign-up notice loses the name and the person''s message');

select is(pg_temp.note('namesake')->>'player_name', 'Petter Åttesen',
  'the same name with ANOTHER id next to it is someone else and stays');

select is(pg_temp.note('relative')->>'approver_name', 'Kari Åttesen',
  'another person with the same last name stays');

select is(pg_temp.note('relative')->>'game_name', 'Petter Åttesen Open',
  'game_name is not a person key and stays, also when it holds the name');

select ok(
  pg_temp.note('evening')->'unanswered_names' = '["Kari"]'::jsonb
    and (pg_temp.note('evening')->>'unanswered_more')::int = 1,
  'the first name leaves the evening status and is counted in unanswered_more');

select is(
  (select round_report from public.games where id = torny_rls.game_id()),
  null,
  'the round report that names the person is removed');

select ok(
  not pg_temp.note('report-start') ? 'report_start',
  'the first lines of that report leave the «round finished» notice');

select is(
  (select round_report from public.games where id = '00000000-0000-4000-a000-0000000000a9'),
  'Petter Åttesen var ikke med her.',
  'the report of a round the person did not play is not searched');

select is(
  (select actor_name from public.admin_audit_log where actor_user_id = torny_rls.active_id()),
  'Slettet bruker',
  'the name snapshot in the audit log is replaced');

select is(
  (select count(*) from public.kavalkades where user_id = torny_rls.flightmate_id()),
  0::bigint,
  'another player''s Kavalkade that holds the person is deleted (it is rebuilt on next opening)');

select is(
  (select count(*) from public.kavalkades where user_id = torny_rls.submitted_id()),
  1::bigint,
  'a Kavalkade that does not hold the person stays');

select is(
  (select count(*) from public.invitations where invited_by = torny_rls.active_id()),
  0::bigint,
  'the invitations the account sent are deleted');

select is(
  (select count(*) from mentions_before b
     join public.notifications n on n.id = b.id and n.payload = b.payload),
  2::bigint,
  'notices about other people are byte-for-byte unchanged');

select lives_ok(
  format('select public.anonymize_user(%L::uuid)', torny_rls.active_id()),
  'a second call does not raise');

select is(pg_temp.note('capitals')->>'approver_name', 'Slettet bruker',
  'a name stored in capitals with other punctuation is found (the narrowed scan loses nothing)');

select ok(
  pg_temp.note('cancelled')->>'organizer_name' = 'Slettet bruker'
    and not pg_temp.note('cancelled') ? 'message',
  'the cancellation notice loses the organiser''s name and own words');

select is(
  (select round_report from public.games where id = '00000000-0000-4000-a000-0000000000a8'),
  'Pettersen og Åttafjell spilte jevnt hele veien.',
  'a report where the name is only the start of another word stays');

select ok(
  pg_temp.note('reminder')->'flight_mates' = '["Kari"]'::jsonb
    and (pg_temp.note('reminder')->>'flight_mates_more')::int = 2,
  'the first name leaves the flight mates of the reminder and is counted in flight_mates_more');

-- ═════════════════════════════════════════════════════════════════════════════
-- Hard delete — the auth.users cascade fires the trigger
-- ═════════════════════════════════════════════════════════════════════════════
select lives_ok(
  format('delete from auth.users where id = %L::uuid', torny_rls.outsider_id()),
  'an account that never played still hard-deletes');

select is(pg_temp.note('hard')->>'requester_name', 'Slettet bruker',
  'the hard-delete path replaces the name in other people''s notifications too');

-- A guest: the name is a host's text, so only the id is trusted.
select lives_ok(
  $$ delete from auth.users where id = '00000000-0000-4000-a000-0000000000d9'::uuid $$,
  'a guest that is on no roster hard-deletes');

select is(pg_temp.note('relative')->>'approver_name', 'Kari Åttesen',
  'deleting a guest does not touch a namesake''s notice that has no id');

select is(pg_temp.note('guest-id')->>'actor_name', 'Slettet bruker',
  'deleting a guest replaces the name where the guest''s id stands next to it');

-- An account without a completed profile: the masked address is still found.
select lives_ok(
  $$ delete from auth.users where id = '00000000-0000-4000-a000-0000000000d8'::uuid $$,
  'an account that never completed its profile hard-deletes');

select is(pg_temp.note('masked')->>'requester_name', 'Slettet bruker',
  'its masked address is replaced in the club owner''s notice');

-- ═════════════════════════════════════════════════════════════════════════════
-- EXECUTE
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.flightmate_id());

select throws_ok(
  format('select public.scrub_user_mentions(%L::uuid, %L, null, null)',
         torny_rls.submitted_id(), 'RLS Submitted'),
  '42501', null,
  'authenticated is DENIED execute on scrub_user_mentions');

select * from finish();
rollback;
