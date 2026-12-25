-- supabase/tests/league_surveys_rls_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- #3044 (0277): the hostile-request rig for the questionnaire to a league's
-- players, and the rules in submit_league_survey.
--
-- P = active_id and M = flightmate_id (players in league L), O = outsider_id
-- (a signed-in user who is not), A = admin_id. L has an open questionnaire,
-- C a closed one with P in it, N none at all with P in it.
--
-- submit_league_survey, as the server:
--    1  P answers                                        → saved
--    2  …one receipt and one answer in L
--    3  P answers again                                  → already_answered
--    4  …still one receipt and one answer
--    5  O answers                                        → not_participant
--    6  P answers in C, after the deadline               → closed
--    7  P answers in N, never sent                       → closed
--    8  …5-7 wrote nothing
--    9  P has answered, and L closes                     → already_answered
--   10  answers that are not an object                   → 23514, and
--   11  …no receipt is left behind (one transaction)
--   12  the receipt is unique per player and league
-- A direct request as a signed-in player:
--   13  P reads the answers                              → 42501
--   14  P reads the questionnaire row                    → 42501
--   15  P reads receipts                                 → only their own
--   16  M reads receipts                                 → 0 rows (P's is hidden)
--   17-19  P inserts into the three tables               → 42501
--   20-22  P updates the three tables                    → 42501
--   23-25  P deletes from the three tables               → 42501
--   26  P runs submit_league_survey                      → 42501
--   27  anon reads the answers                           → 42501
--   28  anon runs submit_league_survey                   → 42501
-- The global admin:
--   29  A reads the answers                              → 42501
--   30  A changes an answer                              → 42501
-- Without a name:
--   31  league_survey_answers has exactly the columns id, league_id, answers
--   32  …and its only foreign key goes to league_surveys
--   33  league_survey_receipts has exactly the columns league_id, user_id
--   34  no column of league_surveys points at a user
-- Account deletion:
--   35  P's account is deleted: the receipt goes
--   36  …the answer stays
-- The two ways past the first check:
--   37  a receipt lands between the check and the insert → already_answered
--   38  …and leaves one receipt and one answer
--   39  M is removed from the league and answers         → not_participant
-- The last answer (P has deleted the account, and a guest is in the league):
--   40  before it, the questionnaire is open
--   41  M answers                                        → saved
--   42  …the questionnaire is closed
--   43  …both answers are there, as they were written
--   44  …and both rows were written at the same time
--   45  with 20 answers more, the next one leaves them in another order
-- Who can answer is who is counted, in a questionnaire that is open:
--   46  P's account is deleted, the row in the league is not → not_participant
--   47  a guest in the league answers                    → not_participant
--   48  …46-47 wrote nothing
-- The rights themselves (as_service() is postgres, so the cases above say
-- nothing about service_role):
--   49  service_role reads and writes the three tables
--   50  anon and authenticated have one right: authenticated reads receipts
--   51  only service_role runs submit_league_survey
-- Deletion:
--   52  a player is deleted for good: the receipt goes, the answers stay
--   53  the league is deleted: the questionnaire, receipts and answers go
--
-- VERIFICATION GAP: what needs two sessions is not run here. A second send that
-- waits for the first (already_answered, never closed), and an answer that waits
-- for anonymize_user (not_participant), both rest on the lock on the player's row.
--
-- Every probe and its check are separate statements (#1910).
-- Run via: supabase test db (see supabase/tests/README.md)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(53);

\ir fixtures/rls_helpers.psql

create or replace function torny_rls.ls_open()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-304400000001'::uuid $$;
create or replace function torny_rls.ls_closed() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-304400000002'::uuid $$;
create or replace function torny_rls.ls_none()   returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-304400000003'::uuid $$;

-- «receipts/answers» in one league, read as the server.
create or replace function torny_rls.ls_counts(p_league uuid) returns text
  language sql as $$
    select (select count(*) from public.league_survey_receipts where league_id = p_league)::text
        || '/' ||
           (select count(*) from public.league_survey_answers where league_id = p_league)::text
  $$;

grant execute on all functions in schema torny_rls to authenticated, anon, service_role;

-- ── Seed ──────────────────────────────────────────────────────────────────────
select torny_rls.as_service();
select torny_rls.seed_active_game();

insert into public.leagues (id, name, season_start, season_end, standings_model, course_scope, status, created_by)
select id, 'LS liga', current_date - 90, current_date, 'total', 'multi_course', 'finished', torny_rls.admin_id()
  from unnest(array[torny_rls.ls_open(), torny_rls.ls_closed(), torny_rls.ls_none()]) as id;

insert into public.league_players (league_id, user_id) values
  (torny_rls.ls_open(),   torny_rls.active_id()),
  (torny_rls.ls_open(),   torny_rls.flightmate_id()),
  (torny_rls.ls_closed(), torny_rls.active_id()),
  (torny_rls.ls_none(),   torny_rls.active_id());

insert into public.league_surveys (league_id, question_set, opened_at, closes_at) values
  (torny_rls.ls_open(),   'league-v1', now() - interval '1 day',   now() + interval '13 days'),
  (torny_rls.ls_closed(), 'league-v1', now() - interval '15 days', now() - interval '1 day');

-- ═════════════════════════════════════════════════════════════════════════════
-- submit_league_survey
-- ═════════════════════════════════════════════════════════════════════════════
select is(
  public.submit_league_survey(torny_rls.ls_open(), torny_rls.active_id(), '{"league_satisfaction": 5}'),
  'saved', 'case 1: a player in the league answers');
select is(torny_rls.ls_counts(torny_rls.ls_open()), '1/1', 'case 2: one receipt and one answer');

select is(
  public.submit_league_survey(torny_rls.ls_open(), torny_rls.active_id(), '{"league_satisfaction": 1}'),
  'already_answered', 'case 3: the second answer is refused');
select is(torny_rls.ls_counts(torny_rls.ls_open()), '1/1', 'case 4: the second answer left no row');

select is(
  public.submit_league_survey(torny_rls.ls_open(), torny_rls.outsider_id(), '{"league_satisfaction": 5}'),
  'not_participant', 'case 5: someone outside the league is refused');
select is(
  public.submit_league_survey(torny_rls.ls_closed(), torny_rls.active_id(), '{"league_satisfaction": 5}'),
  'closed', 'case 6: refused after the deadline');
select is(
  public.submit_league_survey(torny_rls.ls_none(), torny_rls.active_id(), '{"league_satisfaction": 5}'),
  'closed', 'case 7: refused when nothing has been sent');
select is(
  torny_rls.ls_counts(torny_rls.ls_open()) || ' ' || torny_rls.ls_counts(torny_rls.ls_closed())
    || ' ' || torny_rls.ls_counts(torny_rls.ls_none()),
  '1/1 0/0 0/0', 'case 8: the refused answers wrote nothing');

savepoint case_9;
update public.league_surveys set closes_at = now() - interval '1 hour' where league_id = torny_rls.ls_open();
select is(
  public.submit_league_survey(torny_rls.ls_open(), torny_rls.active_id(), '{"league_satisfaction": 5}'),
  'already_answered', 'case 9: whoever has answered hears that after the deadline too');
rollback to savepoint case_9;

select throws_ok(
  $$ select public.submit_league_survey(torny_rls.ls_open(), torny_rls.flightmate_id(), '[1]') $$,
  '23514', null, 'case 10: answers that are not an object are refused');
select is(torny_rls.ls_counts(torny_rls.ls_open()), '1/1',
  'case 11: a refused answer leaves no receipt, so the player can try again');

select col_is_pk('public', 'league_survey_receipts', array['league_id', 'user_id'],
  'case 12: one receipt per player and league, by the primary key');

-- ═════════════════════════════════════════════════════════════════════════════
-- A direct request as a signed-in player
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_user(torny_rls.active_id());

select throws_ok($$ select * from public.league_survey_answers $$, '42501', null,
  'case 13: a player CANNOT read answers, not even their own');
select throws_ok($$ select * from public.league_surveys $$, '42501', null,
  'case 14: a player CANNOT read the questionnaire row');
select results_eq(
  $$ select user_id from public.league_survey_receipts $$,
  $$ select torny_rls.active_id() $$,
  'case 15: a player reads their own receipt only');

select torny_rls.as_user(torny_rls.flightmate_id());
select is((select count(*)::int from public.league_survey_receipts), 0,
  'case 16: a player CANNOT see that someone else has answered');

select torny_rls.as_user(torny_rls.active_id());
select throws_ok(
  $$ insert into public.league_surveys (league_id, question_set, closes_at)
     values (torny_rls.ls_none(), 'x', now() + interval '1 day') $$,
  '42501', null, 'case 17: a player CANNOT open a questionnaire');
select throws_ok(
  $$ insert into public.league_survey_receipts (league_id, user_id)
     values (torny_rls.ls_open(), torny_rls.flightmate_id()) $$,
  '42501', null, 'case 18: a player CANNOT write a receipt for someone else');
select throws_ok(
  $$ insert into public.league_survey_answers (league_id, answers) values (torny_rls.ls_open(), '{}') $$,
  '42501', null, 'case 19: a player CANNOT write an answer past the function');
select throws_ok(
  $$ update public.league_surveys set closes_at = now() + interval '1 year' $$,
  '42501', null, 'case 20: a player CANNOT move the deadline');
select throws_ok(
  $$ update public.league_survey_receipts set user_id = torny_rls.flightmate_id() $$,
  '42501', null, 'case 21: a player CANNOT hand their receipt to someone else');
select throws_ok(
  $$ update public.league_survey_answers set answers = '{}' $$,
  '42501', null, 'case 22: a player CANNOT change an answer');
select throws_ok($$ delete from public.league_surveys $$, '42501', null,
  'case 23: a player CANNOT delete a questionnaire');
select throws_ok($$ delete from public.league_survey_receipts $$, '42501', null,
  'case 24: a player CANNOT delete their receipt and answer again');
select throws_ok($$ delete from public.league_survey_answers $$, '42501', null,
  'case 25: a player CANNOT delete answers');
select throws_ok(
  $$ select public.submit_league_survey(torny_rls.ls_open(), torny_rls.flightmate_id(), '{}') $$,
  '42501', null, 'case 26: a player CANNOT answer for someone else through the function');

select torny_rls.as_service();
select set_config('role', 'anon', true);
select throws_ok($$ select * from public.league_survey_answers $$, '42501', null,
  'case 27: anon CANNOT read answers');
select throws_ok(
  $$ select public.submit_league_survey(torny_rls.ls_open(), torny_rls.flightmate_id(), '{}') $$,
  '42501', null, 'case 28: anon CANNOT answer');

-- ═════════════════════════════════════════════════════════════════════════════
-- The global admin
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_service();
select torny_rls.as_user(torny_rls.admin_id());
select throws_ok($$ select * from public.league_survey_answers $$, '42501', null,
  'case 29: the admin CANNOT read whole answers past the page');
select throws_ok($$ update public.league_survey_answers set answers = '{}' $$, '42501', null,
  'case 30: the admin CANNOT change an answer');

-- ═════════════════════════════════════════════════════════════════════════════
-- Without a name: nothing in an answer says whose it is
-- ═════════════════════════════════════════════════════════════════════════════
select torny_rls.as_service();
select columns_are('public', 'league_survey_answers', array['id', 'league_id', 'answers'],
  'case 31: an answer holds no user and no time');
select results_eq(
  $$ select confrelid::regclass::text from pg_constraint
      where conrelid = 'public.league_survey_answers'::regclass and contype = 'f' $$,
  $$ values ('league_surveys') $$,
  'case 32: an answer points at the questionnaire and nothing else');
select columns_are('public', 'league_survey_receipts', array['league_id', 'user_id'],
  'case 33: a receipt holds no time and no answer');
select columns_are('public', 'league_surveys',
  array['league_id', 'question_set', 'opened_at', 'closes_at', 'reminder_sent_at', 'sending_since'],
  'case 34: the questionnaire row points at no user');

-- ═════════════════════════════════════════════════════════════════════════════
-- Account deletion
-- ═════════════════════════════════════════════════════════════════════════════
select public.anonymize_user(torny_rls.active_id());
select is(
  (select count(*)::int from public.league_survey_receipts where user_id = torny_rls.active_id()),
  0, 'case 35: the receipt goes with the account');
select is(
  (select count(*)::int from public.league_survey_answers where league_id = torny_rls.ls_open()),
  1, 'case 36: the answer stays');

-- ═════════════════════════════════════════════════════════════════════════════
-- The two ways past the first check
-- ═════════════════════════════════════════════════════════════════════════════
-- The lock on the player's row keeps two sends apart. The trigger puts a receipt
-- in after the check and before the insert all the same, to show that the
-- primary key holds without the lock.
savepoint race;
create function torny_rls.ls_other_send() returns trigger language plpgsql as $$
  begin
    if pg_trigger_depth() = 1 then
      insert into public.league_survey_receipts values (new.league_id, new.user_id);
      insert into public.league_survey_answers (league_id, answers) values (new.league_id, '{"league_satisfaction": 2}');
    end if;
    return new;
  end $$;
create trigger ls_other_send before insert on public.league_survey_receipts
  for each row execute function torny_rls.ls_other_send();
delete from public.league_survey_answers where league_id = torny_rls.ls_open();
select is(
  public.submit_league_survey(torny_rls.ls_open(), torny_rls.flightmate_id(), '{"league_satisfaction": 5}'),
  'already_answered', 'case 37: a receipt that is there already is never answered over');
select is(torny_rls.ls_counts(torny_rls.ls_open()), '1/1',
  'case 38: …and the refused send left neither a receipt nor an answer');
rollback to savepoint race;

delete from public.league_players
 where league_id = torny_rls.ls_open() and user_id = torny_rls.flightmate_id();
select is(
  public.submit_league_survey(torny_rls.ls_open(), torny_rls.flightmate_id(), '{"league_satisfaction": 5}'),
  'not_participant', 'case 39: someone removed from the league is refused');

-- ═════════════════════════════════════════════════════════════════════════════
-- The last answer
-- ═════════════════════════════════════════════════════════════════════════════
insert into public.league_players (league_id, user_id) values
  (torny_rls.ls_open(), torny_rls.flightmate_id()),
  (torny_rls.ls_open(), torny_rls.outsider_id());
update public.users set is_guest = true where id = torny_rls.outsider_id();
select is((select closes_at > now() from public.league_surveys where league_id = torny_rls.ls_open()),
  true, 'case 40: open while someone has not answered');
select is(
  public.submit_league_survey(torny_rls.ls_open(), torny_rls.flightmate_id(), '{"league_satisfaction": 2}'),
  'saved', 'case 41: the last player answers');
select is((select closes_at > now() from public.league_surveys where league_id = torny_rls.ls_open()),
  false, 'case 42: closed when everyone with an account has answered');
select results_eq(
  $$ select answers->>'league_satisfaction' from public.league_survey_answers
      where league_id = torny_rls.ls_open() order by 1 $$,
  $$ values ('2'), ('5') $$,
  'case 43: every answer is kept as it was written');
select is(
  (select count(distinct (xmin::text, cmin::text))::int from public.league_survey_answers
    where league_id = torny_rls.ls_open()),
  1, 'case 44: the rows do not say which answer came last');

-- Twenty answers in the order of their ids, and nothing else. The chance that
-- they are mixed back into that very order is 1 in 21!.
delete from public.league_survey_answers where league_id = torny_rls.ls_open();
insert into public.league_survey_answers (id, league_id, answers)
  select ('00000000-0000-4000-a000-3044000001' || lpad(i::text, 2, '0'))::uuid,
         torny_rls.ls_open(), jsonb_build_object('n', i)
    from generate_series(1, 20) i;
update public.league_surveys set closes_at = now() + interval '1 day' where league_id = torny_rls.ls_open();
update public.users set is_guest = false where id = torny_rls.outsider_id();
do $$ begin
  perform public.submit_league_survey(torny_rls.ls_open(), torny_rls.outsider_id(), '{"league_satisfaction": 4}');
end $$;
select isnt(
  (select string_agg(coalesce(answers->>'n', 'new'), ',' order by id) from public.league_survey_answers
    where league_id = torny_rls.ls_open() and id::text like '00000000-0000-4000-a000-3044000001%'),
  (select string_agg(i::text, ',' order by i) from generate_series(1, 20) i),
  'case 45: the answers are mixed when a new one comes');

-- ═════════════════════════════════════════════════════════════════════════════
-- Who can answer is who is counted
-- ═════════════════════════════════════════════════════════════════════════════
-- P's account was deleted before case 35. The league is finished, so the row in
-- league_players is still there. Open again: closed is not why they are refused.
insert into public.league_players (league_id, user_id) values (torny_rls.ls_open(), torny_rls.withdrawn_id());
update public.users set is_guest = true where id = torny_rls.withdrawn_id();
update public.league_surveys set closes_at = now() + interval '1 day' where league_id = torny_rls.ls_open();
select is(
  public.submit_league_survey(torny_rls.ls_open(), torny_rls.active_id(), '{"league_satisfaction": 5}'),
  'not_participant', 'case 46: a deleted account CANNOT answer, though the league keeps its row');
select is(
  public.submit_league_survey(torny_rls.ls_open(), torny_rls.withdrawn_id(), '{"league_satisfaction": 5}'),
  'not_participant', 'case 47: a guest CANNOT answer');
select is(torny_rls.ls_counts(torny_rls.ls_open()), '2/21', 'case 48: the refused answers wrote nothing');

-- ═════════════════════════════════════════════════════════════════════════════
-- The rights themselves
-- ═════════════════════════════════════════════════════════════════════════════
create function torny_rls.ls_rights(p_roles text[], p_rights text[]) returns text
  language sql as $$
    select string_agg(r || ' ' || t || ' ' || p, ', ' order by r, t, p)
      from unnest(p_roles) r,
           unnest(array['league_surveys', 'league_survey_receipts', 'league_survey_answers']) t,
           unnest(p_rights) p
     where has_table_privilege(r, 'public.' || t, p)
  $$;
select is(
  array_length(string_to_array(
    torny_rls.ls_rights(array['service_role'], array['SELECT', 'INSERT', 'UPDATE', 'DELETE']), ', '), 1),
  12, 'case 49: service_role reads and writes the three tables');
select is(
  torny_rls.ls_rights(array['anon', 'authenticated'],
    array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']),
  'authenticated league_survey_receipts SELECT',
  'case 50: a signed-in player may read receipts, and that is all anyone else may');
select is(
  (select string_agg(r, ', ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r
    where has_function_privilege(r, 'public.submit_league_survey(uuid, uuid, jsonb)', 'EXECUTE')),
  'service_role', 'case 51: only service_role runs submit_league_survey');

-- ═════════════════════════════════════════════════════════════════════════════
-- Deletion
-- ═════════════════════════════════════════════════════════════════════════════
delete from auth.users where id = torny_rls.outsider_id();
select is(torny_rls.ls_counts(torny_rls.ls_open()), '1/21',
  'case 52: a deleted player takes the receipt along, and leaves the answers');
delete from public.leagues where id = torny_rls.ls_open();
select is(
  torny_rls.ls_counts(torny_rls.ls_open()) || ' '
    || (select count(*) from public.league_surveys where league_id = torny_rls.ls_open())::text,
  '0/0 0', 'case 53: a deleted league takes the questionnaire, the receipts and the answers along');

select * from finish();

rollback;
