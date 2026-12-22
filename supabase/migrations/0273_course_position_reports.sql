-- 0273_course_position_reports.sql
-- =============================================================================
-- #2464 part 3 - players confirm where a course lies.
--
--   1. course_position_reports: one row per player and course, the phone's
--      approximate place when the player said «Ja, bruk posisjonen» in a
--      round on that course (the owner's yes, 22.12: «Ja, bygg uendret»).
--      lat/lng are rounded to 3 decimals (about 100 m) before they are
--      stored. Only the server writes them (app/api/courses/[id]/
--      position-report, service role). A signed-in player reads only their
--      own rows; nobody else sees them.
--   2. anonymize_user: 0259's function with the reports deleted with the
--      account (supabase/tests/users_anonymize_fk_coverage_test.sql lists
--      the column as `deleted`). The course's place, which the reports set
--      or confirmed, stays.
--
-- DIRECTION: additive. Old code never reads the table. Apply BEFORE the code.
-- =============================================================================

-- ── 1. The reports ──────────────────────────────────────────────────────────
create table public.course_position_reports (
  course_id  uuid not null references public.courses(id) on delete cascade,
  user_id    uuid not null references public.users(id) on delete cascade,
  lat        double precision not null,
  lng        double precision not null,
  accuracy_m real null,
  created_at timestamptz not null default now(),
  primary key (course_id, user_id),
  constraint course_position_reports_lat_check check (lat >= -90 and lat <= 90),
  constraint course_position_reports_lng_check check (lng >= -180 and lng <= 180),
  constraint course_position_reports_accuracy_check check (accuracy_m is null or accuracy_m >= 0)
);

comment on table public.course_position_reports is
  '#2464 (0273): omtrentlig posisjon fra spillere som sa ja i en runde på banen, avrundet til 3 desimaler. Skrives bare av serveren; spilleren leser egne rader.';

alter table public.course_position_reports enable row level security;

create policy "course position reports read own"
  on public.course_position_reports for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.course_position_reports from anon;
revoke insert, update, delete on public.course_position_reports from authenticated;

-- ── 2. Account deletion ─────────────────────────────────────────────────────
-- 0259's function, with the reports among the personal rows.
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
  end;
$function$;
