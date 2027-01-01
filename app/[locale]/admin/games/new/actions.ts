'use server';

import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { findGuestIds } from '@/lib/games/createGuestPlayer';
import { findForeignGuestIds } from '@/lib/games/guestOwnership';
import { asTeeChoice, formPlayerTeeBox, teeChoiceToDb } from '@/lib/games/teeChoice';
import {
  buildGameInsertPayload,
  signupDeadlineAfterTeeOff,
  signupDeadlinePassed,
  resolveTeeOffForSave,
  parsePrizesFromFormData,
  teeOffZoneFromForm,
} from '@/lib/games/gamePayload';
import type { GameValidationErrorCode } from '@/lib/games/gamePayload';
import { holeColumns, newRoundHoles } from '@/lib/games/holeChoice';
import { postedNineHoles } from '@/lib/games/postedNineHoles';
import { parseSideTournamentFromFormData } from '@/lib/games/sideTournamentPayload';
import { isMatchplayFamily } from '@/lib/scoring/modes/types';
import { acceptedAtForActor } from '@/lib/games/participantAcceptance';
import { notifyRosterInvites } from '@/lib/games/notifyRosterInvites';
import { isValidActiveGameMode } from '@/lib/formats/validateGameMode';
import { resolveGameClubId } from '@/lib/clubs/gameClubId';
import { isClubTournament } from '@/lib/games/registration';
import { canRepeatWeekly } from '@/lib/games/weeklyRepeat';
import { isStandaloneRound } from '@/lib/games/flightTeeTimes';
import { guestOnlyRoster } from '@/lib/games/guestOnlyRoster';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import { parseInviteEmailList } from '@/lib/games/inviteEmail';
import { sendPublishInvites } from '@/lib/games/sendPublishInvites';
import { earlierRound } from '@/lib/games/earlierRound';
import { isUuid } from '@/lib/url/isUuid';
import type { Database } from '@/lib/database.types';
import { textGuardError, type TextGuardError } from '@/lib/moderation/textGuardError';
// Course handicap is no longer frozen at create-time: the new flow has the
// admin press "Start runden nå" (D5) to flip 'scheduled' → 'active' and
// freeze handicaps then. Until D5 lands, scheduled rows persist with
// course_handicap=null.

/**
 * Feilkoder opprett-actionene kan returnere. Alle har en nøkkel under
 * `wizard.errors.*` i messages/{no,en}.json.
 */
export type CreateGameErrorCode =
  | GameValidationErrorCode
  | 'invalid_game_mode'
  | 'tee_off_required'
  | 'tee_off_in_past'
  | 'only_guests'
  | 'bad_side_ld_count'
  | 'bad_side_ctp_count'
  | 'bad_side_ld_holes'
  | 'bad_side_ctp_holes'
  | 'db_game'
  | 'db_players'
  // An earlier try made the round, and it says something else than the form.
  | 'already_created'
  | 'saved_as_draft'
  // The round is there, and it could not be read.
  | 'no_answer'
  // #3019: the word filter or the 120-character cap on the name (0259).
  | TextGuardError;

/**
 * #1379: feil RETURNERES i stedet for å redirecte. Veiviseren holder all
 * tilstand klient-side, så en redirect tilbake til opprett-ruta monterte
 * skjemaet på nytt og slettet bane, tidspunkt, format, spillere og lag.
 * Suksess redirecter fortsatt (kaster NEXT_REDIRECT), så en returnert
 * verdi betyr alltid at noe gikk galt.
 */
export type CreateGameResult = { error: CreateGameErrorCode | '' };

export async function createGameDraft(
  formData: FormData,
): Promise<CreateGameResult> {
  return createGameInternal(formData, 'draft');
}

export async function createAndPublishGame(
  formData: FormData,
): Promise<CreateGameResult> {
  return createGameInternal(formData, 'publish');
}

/**
 * `id` in the form is the same for every try from one wizard, and becomes the id of
 * the round. A second press, or a try after a lost answer, finds the round from the
 * first (`earlierRound`): it gets what the first try did not get to, and nobody is
 * told twice. A round that has started is left as it is, and so is one that says
 * something else than the form, or that is more than ten minutes old.
 */
async function createGameInternal(
  formData: FormData,
  mode: 'draft' | 'publish',
): Promise<CreateGameResult> {
  // #427: any logged-in user may create their own game (was admin/trusted-only).
  // Gate first so we know `isAdmin` — it decides the success destination.
  // created_by = the user; creator-owned RLS (migration 0071) covers the
  // writes, so there's no service-role bypass anymore.
  const locale = await getLocale();
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect({ href: '/login', locale });
  const userId = user.id;
  // #2321: `name` signs the wizard's e-mail invitations sent at publish.
  const { data: gateProfile } = await supabase
    .from('users')
    .select('is_admin, name')
    .eq('id', userId)
    .single();
  const isAdmin = gateProfile?.is_admin === true;

  // #442: valgfri klubb-tilknytning — bare en klubb du er medlem av og som
  // ikke er utløpt (#50); ellers null, ikke en feil. The rule lives in
  // resolveGameClubId, shared with the edit action (#2433).
  const groupId = await resolveGameClubId(
    supabase,
    userId,
    String(formData.get('group_id') ?? '').trim(),
  );

  // #2433: read here so the payload knows whether this is a club tournament.
  // The membership check and can_manage_tournament (below) are what decide
  // the stored links; the raw cup id is used on purpose for the roster rule:
  // a cup id in the form keeps the roster required even if it is invalid, so
  // it can only make the server stricter.
  const rawTournamentId = String(formData.get('tournament_id') ?? '').trim();

  // #2433: a club tournament publishes without players (members sign up
  // themselves). The club signal is the DB-checked groupId, never the raw
  // form value, so a forged group_id never unlocks an empty roster.
  const clubScoped = isClubTournament({ groupId, tournamentId: rawTournamentId });
  // #2460: «Gjenta hver uke» only for a standalone round. The raw cup id
  // counts, like the roster rule above: it can only make the server stricter.
  const repeatAllowed = canRepeatWeekly({
    tournamentId: rawTournamentId,
    leagueRoundId: null,
    sourceGameId: null,
    groupId,
    teeOffNow: formData.get('tee_off_now') === '1',
    // The balls of a knockout are never made from this form.
    isKnockoutBall: false,
  });
  // #2451: start times per flight for a standalone round, never a cup match.
  // The raw cup id again: it can only make the server stricter.
  const teeIntervalAllowed = isStandaloneRound({ tournamentId: rawTournamentId });
  // #3198: the organiser chooses the holes of a round of its own; a cup match
  // made here is all 18.
  const holeRule = newRoundHoles({ tournamentId: rawTournamentId });
  let nineHoles: boolean;
  try {
    nineHoles = await postedNineHoles(supabase, formData, holeRule);
  } catch (courseError) {
    console.error('[createGameInternal] course read failed', courseError);
    return { error: 'db_game' };
  }
  const payload = buildGameInsertPayload(formData, mode, {
    clubScoped,
    repeatAllowed,
    teeIntervalAllowed,
    holeRule,
    nineHoles,
  });

  if (payload.errorCode) {
    return { error: payload.errorCode };
  }

  // #1009: gjeste-rader (skygge-brukere fra veiviserens «Legg til gjest») må
  // inn via service-role, se game_players-insertene under. Slått opp her så
  // #2570-sperren under kan lese samme sett.
  const guestIds = await findGuestIds(payload.players.map((p) => p.user_id));

  // Audit 20.11 (0251): the guest rows below go in with the service role, so
  // the database guard does not see them. A non-admin brings only guests they
  // made, or already have in a round of their own. The pickers offer no
  // others; this stops a posted id. A failed lookup refuses.
  if (!isAdmin && guestIds.size > 0) {
    try {
      const foreign = await findForeignGuestIds(userId, [...guestIds]);
      if (foreign.size > 0) return { error: 'db_players' };
    } catch (lookupError) {
      console.error('[createGameInternal] guest lookup failed', lookupError);
      return { error: 'db_players' };
    }
  }

  // #2570: a published round with only guests has nobody who can log in and
  // enter scores. Same rule as the wizard's gate (guestOnlyRoster); a failed
  // guest lookup gives an empty set and lets the publish through, so the
  // wizard stays the primary gate.
  if (
    mode === 'publish' &&
    guestOnlyRoster({
      playerIds: payload.players.map((p) => p.user_id),
      guestIds,
      inviteEmailCount: parseInviteEmailList(formData.getAll('invite_email')).length,
    }) === 'block'
  ) {
    return { error: 'only_guests' };
  }

  // F2 (#272): valider game_mode-slug mot formats-tabellen. Erstatter den
  // droppede games_mode_check-CHECK-constraint fra 0047-migrasjonen.
  // En slug som ikke finnes i formats — eller er deaktivert — slipper ikke
  // gjennom her, så manipulerte URL-er eller stale klient-state ikke kan
  // opprette ugyldige games.
  const modeValid = await isValidActiveGameMode(payload.game_mode);
  if (!modeValid) {
    return { error: 'invalid_game_mode' };
  }

  // Tee-off (resolveTeeOffForSave, one home with the edit action): required
  // to publish, optional in a draft, never more than the grace in the past
  // (#902: a past tee-off starts the round on the first visit and sends the
  // countdowns negative). «Nå» (#2463) publishes with the server's clock, so
  // the time spent on the later steps never puts it in the past.
  // #3099: the clock is the device's, and the round keeps that zone.
  const timezone = teeOffZoneFromForm(formData);
  const teeOff = resolveTeeOffForSave({
    raw: String(formData.get('scheduled_tee_off_at') ?? ''),
    now: formData.get('tee_off_now') === '1',
    mode,
    zone: timezone,
  });
  if (!teeOff.ok) {
    return { error: teeOff.error };
  }
  const scheduledTeeOffAt = teeOff.iso;
  // #2482 (U13): the signup deadline lies before the tee-off.
  if (signupDeadlineAfterTeeOff(payload.signup_deadline, scheduledTeeOffAt)) {
    return { error: 'signup_deadline_after_tee_off' };
  }
  // #3199: a draft can wait; its deadline is checked when it is published.
  if (mode === 'publish' && signupDeadlinePassed(payload.signup_deadline)) {
    return { error: 'signup_deadline_passed' };
  }

  // Side-tournament config. Master toggle gates the LD/CTP counts; when off,
  // both counts persist as 0 (matches the DB CHECK in 0024_side_tournament).
  const sideResult = parseSideTournamentFromFormData(formData, payload.hole_range);
  if (!sideResult.ok) {
    return { error: sideResult.errorCode };
  }
  const sidePayload = sideResult.payload;
  const {
    enabled: sideEnabled,
    ldCount: sideLdCount,
    ctpCount: sideCtpCount,
    ldHoles: sideLdHoles,
    ctpHoles: sideCtpHoles,
    disabledCategories: sideDisabledCategories,
  } = sidePayload;

  // #1051: premiebord. Beskjæres til gyldige slott for modusen (matchplay har
  // intet podium → ingen plasseringspremier) + de valgte LD/CTP-countene.
  const prizes = parsePrizesFromFormData(formData, {
    hasPodium: !isMatchplayFamily(payload.game_mode),
    ldCount: sideLdCount,
    ctpCount: sideCtpCount,
  });

  // Cup-link (#47): hvis arrangøren lander via cup-detalj-side, kobles spillet
  // til parent tournament-en. #2207: bare den som styrer cupen kan koble et
  // spill til den — samme regel som databasen håndhever
  // (guard_games_competition_links, 0185). En manipulert verdi, en cup
  // kalleren ikke styrer eller en feil i sjekken gir et vanlig spill uten
  // kobling (samme «ugyldig verdi → null»-mønster som group_id over).
  let tournamentId: string | null = null;
  const tournamentMatchLabelRaw = String(
    formData.get('tournament_match_label') ?? '',
  ).trim();
  if (rawTournamentId) {
    const { data: canManage, error: cupErr } = await supabase.rpc(
      'can_manage_tournament',
      { p_tournament_id: rawTournamentId },
    );
    if (cupErr) {
      console.error('[createGameInternal] cup check failed', cupErr);
    }
    if (canManage === true) tournamentId = rawTournamentId;
  }
  const tournamentMatchLabel =
    tournamentId && tournamentMatchLabelRaw
      ? tournamentMatchLabelRaw.slice(0, 80)
      : null;

  // #3105: a player's own tee must be one the course lists (the database
  // refuses a tee from another course). Read only when the form gives someone
  // a tee, before anything is written.
  let courseTeeIds: ReadonlySet<string> = new Set();
  const ownTeeSent = payload.players.some(
    (p) => String(formData.get(`player_${p.user_id}_tee_box`) ?? '').trim() !== '',
  );
  if (ownTeeSent && payload.course_id) {
    const { data: tees, error: teesError } = await supabase
      .from('tee_boxes')
      .select('id')
      .eq('course_id', payload.course_id)
      .is('archived_at', null);
    if (teesError) {
      console.error('[createGameInternal] course tees read failed', teesError);
      return { error: 'db_game' };
    }
    courseTeeIds = new Set((tees ?? []).map((t) => t.id));
  }

  const fields: Database['public']['Tables']['games']['Insert'] = {
    name: payload.name,
    course_id: payload.course_id,
    tee_box_id: payload.tee_box_id,
    hcp_allowance_pct: payload.hcp_allowance_pct,
    require_peer_approval: payload.require_peer_approval,
    score_visibility: payload.score_visibility,
    // game_mode + mode_config persisterer modus-valget fra form-en. Payload-
    // builderen defaultes til best_ball før fase 4-UI lander, så
    // dagens admin-flyt produserer samme rad som før migrering 0030.
    game_mode: payload.game_mode,
    // #2253/#2625: a new game is stamped with the rules it is created under
    // (solo and team strokeplay rank on net to par). At creation, or when a
    // draft switches format (`editedModeConfig`); never on another edit.
    mode_config: stampNewGameModeConfig(payload.mode_config),
    registration_mode: payload.registration_mode,
    registration_type: payload.registration_type,
    // #369: kun satt til true når registration_mode = 'manual_approval' +
    // checkbox er avhuket — gamePayload.ts force-false ellers.
    let_friends_skip_gate: payload.let_friends_skip_gate,
    // #2482: «Plasser og frist» — the organiser's cap, deadline and list.
    registration_cap: payload.registration_cap,
    signup_deadline: payload.signup_deadline,
    waitlist_enabled: payload.waitlist_enabled,
    // #1049: startkontingent + betalingsmåte. entry_fee_kr = 0 (default) betyr
    // ingen kontingent; payment_link er null når det ikke er noe beløp.
    entry_fee_kr: payload.entry_fee_kr,
    payment_link: payload.payment_link,
    // #1051: premiebord (jsonb). Tomt array = ingen premier (feature av).
    prizes,
    side_tournament_enabled: sideEnabled,
    side_ld_count: sideLdCount,
    side_ctp_count: sideCtpCount,
    // #2283: the hole per slot; null when the toggle is off or no slot has
    // one. The generated type says number[], the column also holds a null
    // element for a slot without a hole (`games_side_holes_valid`).
    side_ld_holes: sideLdHoles as number[] | null,
    side_ctp_holes: sideCtpHoles as number[] | null,
    // v1.2.0: parser garanterer tomt array hvis `enabled === false`, så denne
    // raden trygt persisteres uavhengig av master-toggle-staten.
    side_disabled_categories: sideDisabledCategories,
    // Publishing puts the game in 'scheduled' state — visible to players,
    // but not yet active. The admin separately presses "Start runden nå"
    // (D5) to flip status to 'active' and freeze handicaps.
    status: mode === 'publish' ? 'scheduled' : 'draft',
    scheduled_tee_off_at: scheduledTeeOffAt,
    // #3099: the zone the organiser's clock was in; set once, never edited.
    timezone,
    // #2258: «Shotgun-start» by the tee-off time; first_tee otherwise.
    start_type: payload.start_type,
    // #3198: «Hull», all three columns.
    ...holeColumns(payload.hole_range),
    // #2460: false unless the round may repeat (repeatAllowed above).
    repeat_weekly: payload.repeat_weekly,
    // #2450: «Minn gjengen på runden», on unless the organiser turned it off.
    evening_reminder: payload.evening_reminder,
    // #2451: the minutes between the flights; null for a cup match or a
    // format that goes out as one group (teeIntervalAllowed above).
    tee_interval_minutes: payload.tee_interval_minutes,
    // #2479: the named teams with players; {} when no team has a name.
    team_names: payload.team_names,
    created_by: userId,
    started_at: null,
    group_id: groupId,
    tournament_id: tournamentId,
    tournament_match_label: tournamentMatchLabel,
  };
  const formId = String(formData.get('id') ?? '');
  const id = isUuid(formId) ? formId : undefined;
  const { data: made, error: gameError } = await supabase
    .from('games')
    .insert({ ...(id ? { id } : {}), ...fields })
    .select('id')
    .single();
  const game = made ?? (id && gameError?.code === '23505' ? { id } : null);

  if (!game) {
    const guard = textGuardError(gameError);
    if (guard) return { error: guard };
    console.error('[createGameInternal] game insert failed', gameError);
    return { error: 'db_game' };
  }

  // #1009: gjeste-radene (`guestIds`, slått opp over) må inn via service-role
  // — invite-eligibility-guarden (0115) blokkerer en ikke-admin-arrangørs
  // klient-insert av en gjest (verken venn, medspiller eller klubbmedlem).
  // Vanlige rader beholder request-klienten så RLS-dekningen er uendret;
  // kompensasjonen (delete game) dekker begge inserts.
  const rowAcceptedAt = new Date().toISOString();
  const rows = payload.players.map((p) => {
    const playerGenderUi = asTeeChoice(
      String(formData.get(`player_${p.user_id}_gender`) ?? 'M'),
    );
    return {
      game_id: game.id,
      user_id: p.user_id,
      team_number: p.team_number,
      flight_number: p.flight_number,
      tee_gender: teeChoiceToDb(playerGenderUi),
      // #3105: the player's own tee; null = the round's.
      tee_box_id: formPlayerTeeBox(formData, p.user_id, payload.tee_box_id, courseTeeIds) ?? null,
      // Course handicap is no longer frozen at create-time. Both 'scheduled'
      // and 'draft' rows defer this until the round actually starts (D5).
      course_handicap: null,
      // #463: oppretters egen rad bekreftes nå; andre spillere arrangøren
      // legger til er «Ikke bekreftet» til de selv bekrefter / blir aktive.
      // #1009-unntak: en gjest kan aldri selv bekrefte (ingen innlogging) —
      // arrangøren har avklart deltakelsen, så raden bekreftes ved insert.
      accepted_at: guestIds.has(p.user_id)
        ? rowAcceptedAt
        : acceptedAtForActor(userId, p.user_id, rowAcceptedAt),
    };
  });
  const regularRows = rows.filter((r) => !guestIds.has(r.user_id));
  const guestRows = rows.filter((r) => guestIds.has(r.user_id));
  // The addresses go out at publish, and only without a cup link (the wizard has no
  // e-mail card there).
  const emails =
    mode === 'publish' && !tournamentId ? parseInviteEmailList(formData.getAll('invite_email')) : [];
  let missing = { regular: regularRows, guests: guestRows };
  let started = false;
  /** Reads the round another try made. An error when this one is not to go on with it. */
  const readEarlier = async (): Promise<CreateGameErrorCode | null> => {
    const earlier = await earlierRound({
      id: game.id,
      userId,
      fields,
      regular: regularRows,
      guests: guestRows,
      teeOffNow: formData.get('tee_off_now') === '1',
      emails,
    });
    if (earlier.kind === 'unusable') return 'no_answer';
    if (earlier.kind === 'differs') return 'already_created';
    if (earlier.kind === 'draft') return 'saved_as_draft';
    started = earlier.kind === 'started';
    missing = earlier.kind === 'same' ? earlier : { regular: [], guests: [] };
    return null;
  };
  if (!made) {
    const error = await readEarlier();
    if (error) return { error };
  }

  // Each insert is all or nothing, so a player who is there already means that
  // another try of the same round wrote its players. The round is read again below.
  const failed = (error: { code?: string } | null) => error && !(id && error.code === '23505');
  // Tom regularRows-insert beholdes for en ny runde (PostgREST no-op) så flyten er
  // identisk med før-#1009 når ingen gjester finnes.
  let gpError = null;
  if (made || missing.regular.length > 0) {
    gpError = (await supabase.from('game_players').insert(missing.regular)).error;
  }
  const regularWritten = gpError === null;
  const wroteToEarlier = !made && missing.regular.length + missing.guests.length > 0;
  if (!failed(gpError) && missing.guests.length > 0) {
    gpError = (await getAdminClient().from('game_players').insert(missing.guests)).error;
  }
  if (failed(gpError)) {
    // #737: rull tilbake den committede games-raden. Uten dette etterlater en
    // feilet spiller-insert en foreldreløs game uten spillere — skaperen ser en
    // tom, ødelagt runde i listene sine, og ingen kan rydde den. Skaperen har
    // DELETE-RLS på egne games (0071), så request-klienten kan slette her;
    // game_players cascade-ryddes av FK (0001). Speiler #675-rollbacken i cup/liga.
    console.error('[createGameInternal] game_players insert failed', gpError);
    // Only the try that made the round takes it away, and only when nobody else
    // has put players in it. A failed read leaves it: the next try finds it.
    if (!made) return { error: 'db_players' };
    const mine = new Set(regularWritten ? missing.regular.map((r) => r.user_id) : []);
    const { data: inIt, error: inItError } = await getAdminClient()
      .from('game_players')
      .select('user_id')
      .eq('game_id', game.id);
    if (inItError || (inIt ?? []).some((r) => !mine.has(r.user_id))) {
      console.error('[createGameInternal] round kept after a failed try', { gameId: game.id, error: inItError });
      return { error: 'db_players' };
    }
    // #2223: check the rollback too. An error or 0 rows leaves the orphan
    // behind, so log it with the game id; the answer stays db_players.
    const { data: rolledBack, error: rollbackError } = await supabase
      .from('games')
      .delete()
      .eq('id', game.id)
      .select('id');
    if (rollbackError || (rolledBack ?? []).length === 0) {
      console.error('[createGameInternal] game rollback failed', {
        gameId: game.id,
        error: rollbackError,
      });
    }
    return { error: 'db_players' };
  }

  // Another try has been at the players too: nobody is told before the round is
  // known to have the ones in the form.
  if (wroteToEarlier || !regularWritten || gpError) {
    const error = await readEarlier();
    if (error) return { error };
  }

  // #2445: a draft notifies nobody; publishing sends the roster its `invite`
  // notice. Who gets one (not the caller, not the organiser, no guests, no
  // withdrawn players, nobody already invited) lives in notifyRosterInvites.
  // Best-effort: it throws on a DB error, and neither that nor a refusal ever
  // stops the publish.
  if (mode === 'publish' && !started) {
    try {
      const notified = await notifyRosterInvites({ gameId: game.id, inviterUserId: userId });
      if (!notified.ok) {
        console.error('[createGameInternal] roster invites failed', {
          gameId: game.id,
          reason: notified.reason,
        });
      }
    } catch (error) {
      console.error('[createGameInternal] roster invites failed', { gameId: game.id, error });
    }
  }

  // #2321: the addresses from the wizard's «Inviter på e-post» go out now
  // that the game exists. The gate the core's file header asks for is above: the
  // logged-in user created this game with `created_by` = themselves, in this try
  // or an earlier one. A failed address never stops the publish; it only adds the
  // warning banner.
  let invitesFailed = false;
  if (emails.length > 0 && !started) {
    const sent = await sendPublishInvites({
      client: supabase,
      gameId: game.id,
      inviterUserId: userId,
      inviterName: gateProfile?.name ?? null,
      isAdmin,
      emails,
      once: true,
    });
    invitesFailed = sent.failed > 0;
  }

  // Hvis spillet er koblet til en cup, refresh cup-sidene så /admin/cup/[id]
  // og /cup/[id] viser den nye matchen umiddelbart, og redirect tilbake til
  // cup-detaljsiden i stedet for game-detalj.
  if (tournamentId) {
    const { revalidatePath } = await import(
      '@/lib/i18n/revalidateLocalePath'
    );
    revalidatePath(`/admin/cup/${tournamentId}`);
    revalidatePath(`/cup/${tournamentId}`);
    redirect({ href: `/admin/cup/${tournamentId}?status=match_added`, locale });
  }

  // #2458: a publish lands on the receipt, for admin and organiser alike. It
  // replaces the wizard in the history (a server action pushes by default),
  // so «Tilbake» from the game goes to the receipt, never into the wizard. A
  // failed e-mail invitation goes first and keeps the redirects below.
  if (mode === 'publish' && !invitesFailed) {
    redirect({ href: `/games/${game.id}/klar`, locale }, 'replace');
  }

  if (isAdmin) {
    redirect({
      href: `/admin/games/${game.id}?status=${mode === 'publish' ? 'scheduled' : 'draft_created'}${invitesFailed ? '&error=invites_failed' : ''}`,
      locale,
    });
  }
  // #2321: the players page is where «Inviter på e-post» lives, so a failed
  // invitation lands there with the banner instead of on game-home.
  if (invitesFailed) {
    redirect({ href: `/games/${game.id}/spillere?error=invites_failed`, locale });
  }
  // Trusted-non-admin creator (#198): admin-layouten ville bounce-et dem fra
  // /admin/* til `/`, så de aldri så spillet sitt. Send dem rett til game-home
  // (spiller-visningen) i stedet for blindveien (#363).
  redirect({ href: `/games/${game.id}`, locale });
}
