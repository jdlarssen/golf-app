-- supabase/tests/contact_messages_rls_test.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- #3074 (0262): the hostile-request rig for contact_messages. The inbound
-- route inserts with the service role; only admins read, change and delete.
--
-- U = active_id (a signed-in player, is_admin = false), A = admin_id.
--
--    1. the service role inserts a message                 ALLOWED
--    2. U reads messages                                   0 rows
--    3. U inserts a message                                FORBIDDEN
--    4. U marks every message handled                      0 rows changed
--    5. U deletes every message                            0 rows changed
--    6. the message is still there, unhandled              1 row
--    7. A reads messages                                   1 row
--    8. A marks the message handled                        1 row changed
--    9. A inserts a message                                FORBIDDEN
--   10. A deletes the message                              1 row changed
--   11. a new resend_email_id                              ALLOWED
--   12. the same resend_email_id again                     FORBIDDEN (unique)
--   13. a body over 20 000 characters                      FORBIDDEN (check)
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

\ir fixtures/rls_helpers.psql

select torny_rls.as_service();
select torny_rls.seed_active_game();

-- ── Probes (rolled back with the transaction) ───────────────────────────────

create or replace function torny_rls.try_insert_contact(p_email_id text, p_body text)
  returns boolean
  language plpgsql
  as $$
  begin
    insert into public.contact_messages (resend_email_id, from_address, body_text, received_at)
    values (p_email_id, 'avsender@example.com', p_body, now());
    return true;
  exception
    when insufficient_privilege or unique_violation or check_violation then return false;
  end;
  $$;

create or replace function torny_rls.count_contacts()
  returns int
  language plpgsql
  as $$
  declare v_count int;
  begin
    select count(*) into v_count from public.contact_messages;
    return v_count;
  exception
    when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.try_handle_contacts(p_by uuid)
  returns int
  language plpgsql
  as $$
  declare v_rows int;
  begin
    update public.contact_messages set handled_at = now(), handled_by = p_by;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception
    when insufficient_privilege then return -1;
  end;
  $$;

create or replace function torny_rls.try_delete_contacts()
  returns int
  language plpgsql
  as $$
  declare v_rows int;
  begin
    delete from public.contact_messages;
    get diagnostics v_rows = row_count;
    return v_rows;
  exception
    when insufficient_privilege then return -1;
  end;
  $$;

-- ── The route's write ───────────────────────────────────────────────────────

select ok(torny_rls.try_insert_contact('rls-email-1', 'Hei, jeg har et spørsmål.'),
  '1. the service role inserts a message');

-- ── A signed-in player ──────────────────────────────────────────────────────

select torny_rls.as_user(torny_rls.active_id());
select is(torny_rls.count_contacts(), 0, '2. a player sees no messages');
select ok(not torny_rls.try_insert_contact('rls-email-2', 'Forfalsket'),
  '3. a player cannot insert a message');
select is(torny_rls.try_handle_contacts(torny_rls.active_id()), 0,
  '4. a player cannot mark a message handled');
select is(torny_rls.try_delete_contacts(), 0, '5. a player cannot delete a message');

select torny_rls.as_service();
select is(
  (select count(*)::int from public.contact_messages where handled_at is null),
  1,
  '6. the message is still there, unhandled'
);

-- ── An admin ────────────────────────────────────────────────────────────────

select torny_rls.as_user(torny_rls.admin_id());
select is(torny_rls.count_contacts(), 1, '7. an admin sees the message');
select is(torny_rls.try_handle_contacts(torny_rls.admin_id()), 1,
  '8. an admin marks the message handled');
select ok(not torny_rls.try_insert_contact('rls-email-3', 'Fra admin'),
  '9. an admin cannot insert a message either (only the route writes)');
select is(torny_rls.try_delete_contacts(), 1, '10. an admin deletes the message');

-- ── Table rules ─────────────────────────────────────────────────────────────

select torny_rls.as_service();
select ok(torny_rls.try_insert_contact('rls-email-4', 'Første gang'),
  '11. a new Resend e-mail makes a row');
select ok(not torny_rls.try_insert_contact('rls-email-4', 'Andre gang'),
  '12. the same Resend e-mail cannot make a second row');
select ok(not torny_rls.try_insert_contact('rls-email-5', repeat('x', 20001)),
  '13. a body over 20 000 characters is refused');

select * from finish();

rollback;
