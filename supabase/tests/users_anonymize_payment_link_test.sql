-- supabase/tests/users_anonymize_payment_link_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Integration test (0290, #3044): the Vipps number or payment link an organiser
-- entered is deleted with the account.
--
--    1. it leaves a finished round the account made
--    2. ... a draft
--    3. ... a planned round
--    4. the entry fee of the round stays
--    5. it leaves the payment reminder in a player's inbox
--    6. the rest of that reminder stays
--    7. another organiser's round keeps its number, also when the account played
--    8. another organiser's reminder keeps its number
--    9. an account that made rounds without a number is deleted as before
--   10. ... and its round is still there
--   11. a second call does not raise
--   12. a round is deleted: the number leaves its reminder
--   13. ... which is still in the inbox
--   14. ... and another round's reminder keeps its number
--   15. a signed-in user cannot call the trigger function
--
-- See supabase/tests/README.md for how to run.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

create schema if not exists torny_pl;
create or replace function torny_pl.id(p_n int) returns uuid language sql immutable as
  $$ select ('00000000-0000-4000-b000-0000029000' || lpad(p_n::text, 2, '0'))::uuid $$;

-- 1: the organiser who deletes the account. 2: another organiser. 3: an organiser without a number. 4: a player.
insert into auth.users (id, instance_id, aud, role, email)
  select torny_pl.id(n), '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', 'pl-' || n || '@example.test'
    from generate_series(1, 4) n;
insert into public.users (id, email, name, is_admin)
  select torny_pl.id(n), 'pl-' || n || '@example.test', 'PL Player ' || n, false from generate_series(1, 4) n
on conflict (id) do update set email = excluded.email, name = excluded.name, is_admin = excluded.is_admin;

insert into public.courses (id, name, created_by) values (torny_pl.id(10), 'PL Test Course', torny_pl.id(2));
insert into public.course_holes (course_id, hole_number, stroke_index, par_mens, par_ladies, par_juniors)
  select torny_pl.id(10), h, h, 4, 4, 4 from generate_series(1, 18) h;
insert into public.tee_boxes (id, course_id, name, slope_mens, course_rating_mens, par_total_mens)
  values (torny_pl.id(11), torny_pl.id(10), 'White', 113, 70.0, 72);

insert into public.games (id, name, course_id, tee_box_id, status, game_mode, created_by, started_at, entry_fee_kr, payment_link) values
  (torny_pl.id(20), 'PL Finished',  torny_pl.id(10), torny_pl.id(11), 'finished',  'solo_strokeplay', torny_pl.id(1), now(), 100, '12345'),
  (torny_pl.id(21), 'PL Draft',     torny_pl.id(10), torny_pl.id(11), 'draft',     'solo_strokeplay', torny_pl.id(1), null,  100, 'https://pay.example.test/a'),
  (torny_pl.id(22), 'PL Scheduled', torny_pl.id(10), torny_pl.id(11), 'scheduled', 'solo_strokeplay', torny_pl.id(1), null,  100, '12345'),
  (torny_pl.id(23), 'PL Other',     torny_pl.id(10), torny_pl.id(11), 'finished',  'solo_strokeplay', torny_pl.id(2), now(), 200, '67890'),
  (torny_pl.id(25), 'PL Deleted',   torny_pl.id(10), torny_pl.id(11), 'draft',     'solo_strokeplay', torny_pl.id(2), null,  200, '67890'),
  (torny_pl.id(24), 'PL No link',   torny_pl.id(10), torny_pl.id(11), 'finished',  'solo_strokeplay', torny_pl.id(3), now(), 0,   null);

insert into public.game_players (game_id, user_id, team_number, flight_number) values
  (torny_pl.id(20), torny_pl.id(1), 1, 1),
  (torny_pl.id(23), torny_pl.id(1), 1, 1),
  (torny_pl.id(24), torny_pl.id(3), 1, 1);

insert into public.notifications (id, user_id, kind, payload)
  select torny_pl.id(n), torny_pl.id(4), 'payment_reminder',
         jsonb_build_object('game_id', torny_pl.id(g), 'game_name', 'PL', 'entry_fee_kr', 100, 'payment_link', link)
    from (values (30, 20, '12345'), (31, 23, '67890'), (32, 25, '67890')) v(n, g, link);

select public.anonymize_user(torny_pl.id(1));

select is((select payment_link from public.games where id = torny_pl.id(20)), null, '#3044: the number leaves a finished round');
select is((select payment_link from public.games where id = torny_pl.id(21)), null, '#3044: the link leaves a draft');
select is((select payment_link from public.games where id = torny_pl.id(22)), null, '#3044: the number leaves a planned round');
select is((select entry_fee_kr from public.games where id = torny_pl.id(20)), 100, '#3044: the entry fee stays');
select ok(not (select payload ? 'payment_link' from public.notifications where id = torny_pl.id(30)),
  '#3044: the number leaves the reminder in a player''s inbox');
select is((select payload from public.notifications where id = torny_pl.id(30)),
  jsonb_build_object('game_id', torny_pl.id(20), 'game_name', 'PL', 'entry_fee_kr', 100),
  '#3044: the rest of the reminder stays');
select is((select payment_link from public.games where id = torny_pl.id(23)), '67890',
  '#3044: another organiser''s round keeps its number');
select is((select payload->>'payment_link' from public.notifications where id = torny_pl.id(31)), '67890',
  '#3044: another organiser''s reminder keeps its number');

select lives_ok($$ select public.anonymize_user(torny_pl.id(3)) $$, '#3044: an account without a number is deleted as before');
select ok(exists (select 1 from public.games where id = torny_pl.id(24)), '#3044: its round is still there');
select lives_ok($$ select public.anonymize_user(torny_pl.id(1)) $$, '#3044: a second call does not raise');

delete from public.games where id = torny_pl.id(25);
select ok(not (select payload ? 'payment_link' from public.notifications where id = torny_pl.id(32)),
  '#3044: a deleted round takes the number out of its reminder');
select is((select payload->>'game_name' from public.notifications where id = torny_pl.id(32)), 'PL', '#3044: that reminder is still in the inbox');
select is((select payload->>'payment_link' from public.notifications where id = torny_pl.id(31)), '67890',
  '#3044: the reminder for another round keeps its number');
select ok(not has_function_privilege('authenticated', 'public.clear_payment_link_from_reminders()', 'execute'),
  '#3044: a signed-in user cannot call the trigger function');

select * from finish();
rollback;
