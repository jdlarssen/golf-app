-- 0290: the Vipps number or payment link an organiser entered is deleted with
-- the account (#3044).
--
-- RULE. The number is in two places: games.payment_link, and the copy in the
-- payload of the payment reminders in the players' inboxes. It belongs to the
-- account that made the round (games.created_by, which never changes hands).
--
--   * The account is deleted: the number leaves every round it made, whatever
--     the status, and the reminders for those rounds. (anonymize_user)
--   * A round is deleted: the number leaves the reminders for that round. The
--     reminder has the round's id only, so this is the last time anyone can
--     tell whose number it is. (trigger on games)
--   * Rows from before this migration follow the same two rules. (section 4)
--
-- Another organiser's number is never touched. A reminder keeps everything but
-- the number: `payment_link` is optional in its schema
-- (lib/notifications/types.ts), and no reader needs it.
--
-- anonymize_user: the live body on staging 2026-12-31 (md5(prosrc) f934bb5a,
-- byte-identical to 0277) plus the two updates at the end. create or replace
-- keeps the grants (postgres and service_role).
--
-- Order: apply BEFORE the code. The deletion page in the same change says that
-- the number is deleted, and that is true only once this is applied. The code
-- that is live today works with it: same signature, nothing new to read.

-- ─── 1. Find the reminders for a round ─────────────────────────────────────
-- Without it, each deleted round would read every notification.
create index if not exists notifications_payment_reminder_game
  on public.notifications ((payload->>'game_id'))
  where kind = 'payment_reminder';

-- ─── 2. The account is deleted ─────────────────────────────────────────────

create or replace function public.anonymize_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
  declare
    v_email text;
    v_is_admin boolean;
    v_name text;
    v_nickname text;
    v_deleted_at timestamptz;
  begin
    select email, is_admin, name, nickname, deleted_at
      into v_email, v_is_admin, v_name, v_nickname, v_deleted_at
      from public.users where id = p_user_id for update;

    if not found then
      raise exception 'user not found (public.users.id = %)', p_user_id
        using errcode = 'no_data_found';
    end if;

    if v_is_admin then
      raise exception 'admin accounts cannot be anonymized (public.users.is_admin)'
        using errcode = 'insufficient_privilege';
    end if;

    -- ─── Klubb-vakt (#1910) ───────────────────────────────────────────────
    -- Før noe skrives: eneste eier av en klubb med andre medlemmer ville
    -- etterlatt klubben eierløs, fordi 0110-vakta slipper service-role gjennom.
    if public.is_sole_club_owner(p_user_id) then
      raise exception 'sole_club_owner'
        using
          errcode = 'P0001',
          detail  = 'The account is the only owner of at least one club that has other members.',
          hint    = 'Transfer club ownership (set_club_member_role) before deleting the account.';
    end if;

    -- ─── Other people's rows (0253) ───────────────────────────────────────
    -- Before the withdrawal and the scrub: the roster rows and the real name
    -- are still there to match on. A second run finds the tombstone and skips
    -- (the name is already «Slettet bruker»).
    if v_deleted_at is null then
      perform public.scrub_user_mentions(p_user_id, v_name, v_nickname, v_email);
    end if;

    -- ─── Frafall (#1909) ──────────────────────────────────────────────────
    -- Før scrubben, så radene fortsatt kan finnes på user_id.

    -- (1) Spill som PÅGÅR: raden og scorene består — historikken til
    -- flightkameratene skal ikke endres — men merkes trukket.
    -- endGameCore hopper over withdrawn_at-rader uansett modus, så
    -- arrangøren kan avslutte uten å vente på en levering som aldri kommer.
    -- coalesce ⇒ idempotent: et frafall som alt fantes beholder sitt tidspunkt.
    update public.game_players gp set
      withdrawn_at = coalesce(gp.withdrawn_at, now()),
      withdrawn_by_user_id = coalesce(gp.withdrawn_by_user_id, p_user_id)
    from public.games g
    where gp.game_id = g.id
      and gp.user_id = p_user_id
      and g.status = 'active';

    -- (2) Spill som IKKE har startet: raden fjernes helt, slik webbens
    -- pre-start-frafall gjør. Ingen score finnes å bevare, og et tomt sete er
    -- ærligere enn en «Slettet bruker» i oppsettet.
    delete from public.game_players gp
    using public.games g
    where gp.game_id = g.id
      and gp.user_id = p_user_id
      and g.status in ('draft', 'scheduled');

    -- (3) Cuper som ikke er avsluttet: deltaker-raden fjernes. Uten dette
    -- trekker generate-wizarden (tournament_participants er dens ENESTE
    -- spillerkilde) den slettede brukeren inn i neste runde igjen — frafallet
    -- fra (1)/(2) ville vært midlertidig. Kaptein-/lagrolle følger med raden;
    -- arrangøren utpeker ny. Avsluttede cuper beholder raden (historikk).
    delete from public.tournament_participants tp
    using public.tournaments t
    where tp.tournament_id = t.id
      and tp.user_id = p_user_id
      and t.status <> 'finished';

    -- (4) Ligaer som ikke er avsluttet: medlemskapet fjernes, slik
    -- removeLeaguePlayer gjør. Hindrer re-rostering ved neste runde-
    -- opprettelse. Spilte runder (game_players/scores) består.
    delete from public.league_players lp
    using public.leagues l
    where lp.league_id = l.id
      and lp.user_id = p_user_id
      and l.status <> 'finished';

    -- (5) Kaptein-uttakets seter (0172) i uavsluttede cuper frigjøres.
    -- user_id er NOT NULL, så raden slettes; kapteinen fyller setet på nytt.
    delete from public.cup_lineup_slots s
    using public.cup_lineup_sessions ses, public.tournaments t
    where s.session_id = ses.id
      and ses.tournament_id = t.id
      and s.user_id = p_user_id
      and t.status <> 'finished';

    -- ─── Scrub (0131/0142; level fra 0210) ───────────────────────────────

    update public.users set
      name = 'Slettet bruker',
      nickname = null,
      email = 'slettet+' || p_user_id || '@deleted.tornygolf.no',
      gender = null,
      locale = null,
      last_seen_at = null,
      hcp_index = 54.0,
      level = 'normal',
      friend_code = public.generate_friend_code(),
      product_updates_unsubscribed_at = coalesce(product_updates_unsubscribed_at, now()),
      deleted_at = coalesce(deleted_at, now())
    where id = p_user_id;

    -- Personlige/sosiale rader: CASCADE-reglene deres fyrer aldri når
    -- users-raden består, så de må slettes eksplisitt her.
    delete from public.friendships
      where requester_id = p_user_id or addressee_id = p_user_id;
    delete from public.push_subscriptions where user_id = p_user_id;
    delete from public.apns_tokens where user_id = p_user_id;
    delete from public.fcm_tokens where user_id = p_user_id;
    delete from public.kavalkades where user_id = p_user_id;
    delete from public.kavalkade_shares where user_id = p_user_id;
    -- Handicap-historikken (#2256, 0195). Står etter scrubben: hcp_index = 54.0
    -- der over fyrer ikke historikk-triggeren for en slettet konto, men raden
    -- ryddes uansett her.
    delete from public.handicap_history where user_id = p_user_id;
    -- AI-samtykket (#2561, 0210). Raden følger kontoen; uten den ville et
    -- «ja» eller «nei» blitt stående etter slettingen.
    delete from public.ai_consents where user_id = p_user_id;
    -- Varselvalgene (#2315, 0236). Raden følger kontoen.
    delete from public.notification_preferences where user_id = p_user_id;
    delete from public.notifications where user_id = p_user_id;
    -- Månedsbrevets mottakerlogg (0246, 0247). Raden sier hvilke måneder
    -- kontoen fikk brevet, og følger kontoen som varslene.
    delete from public.product_update_digest_recipients where user_id = p_user_id;
    delete from public.group_members where user_id = p_user_id;
    delete from public.group_join_requests where user_id = p_user_id;
    delete from public.game_registration_requests where user_id = p_user_id;
    delete from public.idea_submissions where user_id = p_user_id;
    delete from public.reactions where user_id = p_user_id;
    -- #3019 (0259): blocks both ways, the accepted terms, and the reports the
    -- account sent or that were about it. A report an admin handled keeps its
    -- row when the admin is deleted, without the pointer.
    delete from public.user_blocks where blocker_id = p_user_id;
    delete from public.user_blocks where blocked_id = p_user_id;
    delete from public.terms_acceptances where user_id = p_user_id;
    delete from public.content_reports where reporter_id = p_user_id;
    delete from public.content_reports where target_user_id = p_user_id;
    update public.content_reports set handled_by = null where handled_by = p_user_id;
    -- #2464 (0273): where the account stood on a course. The course's place
    -- stays; the reports that confirmed it go with the account.
    delete from public.course_position_reports where user_id = p_user_id;
    -- #3044 (0277): that the account answered a league survey. The answer itself
    -- has no name and no link to the account, so it stays.
    delete from public.league_survey_receipts where user_id = p_user_id;

    -- Green pins (#1210, 0142): dugnadsdataen beholdes, sporbarheten fjernes —
    -- samme SET NULL som FK-en ville gjort om users-raden faktisk ble slettet.
    update public.green_pins set user_id = null where user_id = p_user_id;

    -- Invitasjons-rader med den ekte e-posten er PII og slettes. Ved re-kjøring
    -- er v_email allerede randomisert og matcher ingenting.
    delete from public.invitations where lower(email) = lower(v_email);
    delete from public.club_invitations where lower(email) = lower(v_email);

    -- Invitations the account SENT (0253). Each row ties another person's
    -- e-mail address to this account, and an open one would make its receiver
    -- a friend of a deleted account at their next login. The receipts of
    -- «Legg til venn på e-post» (invitation_receipts, 0252) follow by cascade.
    -- Club invitations stay: they belong to the club, and the row holds only
    -- the pointer to the scrubbed account.
    delete from public.invitations where invited_by = p_user_id;

    -- #3044 (0290): the Vipps number or payment link the account entered, in
    -- every round it made, whatever the status, and in the payment reminders
    -- for those rounds in other players' inboxes. The rounds, the entry fee
    -- and the rest of the reminder stay.
    update public.notifications n
       set payload = n.payload - 'payment_link'
     where n.kind = 'payment_reminder'
       and n.payload ? 'payment_link'
       and n.payload->>'game_id' in (
         select g.id::text from public.games g where g.created_by = p_user_id);
    update public.games
       set payment_link = null
     where created_by = p_user_id
       and payment_link is not null;
  end;
$function$;

-- ─── 3. A round is deleted ─────────────────────────────────────────────────
-- Once per statement, so a cup that takes its rounds with it asks once.
-- SECURITY DEFINER: the one who deletes the round cannot write other players'
-- notifications.
create or replace function public.clear_payment_link_from_reminders()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $function$
  begin
    update public.notifications n
       set payload = n.payload - 'payment_link'
      from deleted_games d
     where n.kind = 'payment_reminder'
       and n.payload->>'game_id' = d.id::text
       and n.payload ? 'payment_link';
    return null;
  end;
$function$;

comment on function public.clear_payment_link_from_reminders() is
  '#3044 (0290): AFTER DELETE on games, once per statement. Takes the Vipps '
  'number or payment link out of the payment reminders for the deleted rounds. '
  'The reminders stay.';

revoke execute on function public.clear_payment_link_from_reminders() from public, anon, authenticated;

create trigger clear_payment_link_from_reminders
  after delete on public.games
  referencing old table as deleted_games
  for each statement execute function public.clear_payment_link_from_reminders();

-- ─── 4. Rows from before this migration ────────────────────────────────────
update public.notifications n
   set payload = n.payload - 'payment_link'
 where n.kind = 'payment_reminder'
   and n.payload ? 'payment_link'
   and not exists (
     select 1
       from public.games g
       left join public.users u on u.id = g.created_by
      where g.id::text = n.payload->>'game_id'
        and u.deleted_at is null);

update public.games g
   set payment_link = null
  from public.users u
 where u.id = g.created_by
   and u.deleted_at is not null
   and g.payment_link is not null;
