'use server';

import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { gameHasStarted } from '@/lib/games/gameHasStarted';
import { isMiniCupRosterLocked } from '@/lib/games/miniCupGuard';
import { promoteWaitlist } from '@/lib/games/promoteWaitlist';
import { getServerClient } from '@/lib/supabase/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { requireAdminOrCreator } from '@/lib/admin/auth';
import { findGuestIds } from '@/lib/games/createGuestPlayer';
import { findForeignGuestIds } from '@/lib/games/guestOwnership';
import { asTeeChoice, formPlayerTeeBox, teeChoiceToDb } from '@/lib/games/teeChoice';
import {
  buildGameInsertPayload,
  formatOsloDateTimeLocal,
  sentSeats,
  signupDeadlineAfterTeeOff,
  signupDeadlinePassed,
  resolveTeeOffForSave,
  parsePrizesFromFormData,
} from '@/lib/games/gamePayload';
import { editedModeConfig } from '@/lib/games/modeConfigEdit';
import { isKnockoutBall, readMiniCupConfig } from '@/lib/games/miniCup';
import { isKnockoutBallLocked, isKnockoutPlayerTwice, KNOCKOUT_PLAYER_TWICE } from '@/lib/knockout/ballGuard';
import { readMixedRoundConfig } from '@/lib/games/mixedRound';
import { isValidActiveGameMode } from '@/lib/formats/validateGameMode';
import {
  formOwnsFlight,
  parseLoadedRoster,
  planRosterEdit,
  seatsFreedByPlan,
  plannedInsertIds,
  touchesCupRoster,
  undoRosterPatches,
  type DesiredRosterRow,
  type RosterEditPlan,
} from '@/lib/games/rosterEdit';
import { expectAffected, expectOne } from '@/lib/supabase/affectedRows';
import { resolveTimeZone } from '@/lib/format/zoneTime';
import { holeColumns, storedRoundHoles } from '@/lib/games/holeChoice';
import { postedNineHoles } from '@/lib/games/postedNineHoles';
import { parseSideTournamentFromFormData } from '@/lib/games/sideTournamentPayload';
import { sideTournamentRange } from '@/lib/games/sideCategories';
import { isMatchplayFamily, type GameMode } from '@/lib/scoring/modes/types';
import { registrationSeatTeamSize } from '@/lib/games/teamFormatLimits';
import { isEditSection } from '@/lib/games/editSections';
import { notifyInvitedToGame } from '@/lib/notifications/notifyInvitedToGame';
import { notifyRosterInvites } from '@/lib/games/notifyRosterInvites';
import { notifyGameMoved } from '@/lib/notifications/notifyGameMoved';
import {
  notifyTeeTimeChanged,
  readTeeTimeSnapshot,
} from '@/lib/notifications/notifyTeeTimeChanged';
import { isTeeOffMove } from '@/lib/games/moveGameChoices';
import { bundleLock, cupTimeLock, hasMatchesOnIt, readFailed } from '@/lib/games/roundBundle';
import { isClubTournament } from '@/lib/games/registration';
import { canRepeatWeekly } from '@/lib/games/weeklyRepeat';
import { isStandaloneRound } from '@/lib/games/flightTeeTimes';
import { guestOnlyRoster } from '@/lib/games/guestOnlyRoster';
import { removeReplacedSponsorLogos } from '@/lib/games/sponsorLogoCleanup';
import { resolveGameClubId } from '@/lib/clubs/gameClubId';
import { parseInviteEmailList } from '@/lib/games/inviteEmail';
import { sendPublishInvites } from '@/lib/games/sendPublishInvites';
import { sendHeldGameInvites } from '@/lib/games/sendHeldGameInvites';
import type { Tables } from '@/lib/database.types';
import { textGuardError } from '@/lib/moderation/textGuardError';

type UpdateMode = 'save_draft' | 'publish' | 'update_scheduled';

/**
 * #2210: the tee category the form sent for a player, or `null` when it sent
 * none. `null` keeps the stored category instead of overwriting it with 'mens'.
 */
function formTeeGender(
  formData: FormData,
  userId: string,
): 'mens' | 'ladies' | 'juniors' | null {
  const raw = String(formData.get(`player_${userId}_gender`) ?? '').trim();
  return raw ? teeChoiceToDb(asTeeChoice(raw)) : null;
}

/**
 * What the form gets back when it must be put right before it can be saved. The page stays, so
 * what was typed stands: a redirect started the form over with what is stored. A save that went
 * through redirects, as in «Opprett spill» (`CreateGameResult`), and so does one for a round this
 * form cannot change at all (`not_editable`, `bundleLock`). `held` goes with
 * `registration_cap_below_held`. The codes have their texts under `wizard.errors`.
 */
export type EditGameResult = { error: string; held?: number };

export async function saveDraftAction(gameId: string, formData: FormData): Promise<EditGameResult> {
  return updateGameInternal(gameId, formData, 'save_draft');
}

export async function publishFromDraftAction(
  gameId: string,
  formData: FormData,
): Promise<EditGameResult> {
  return updateGameInternal(gameId, formData, 'publish');
}

export async function updateScheduledAction(
  gameId: string,
  formData: FormData,
): Promise<EditGameResult> {
  return updateGameInternal(gameId, formData, 'update_scheduled');
}

async function updateGameInternal(
  gameId: string,
  formData: FormData,
  mode: UpdateMode,
): Promise<EditGameResult> {
  const locale = await getLocale();
  const supabase = await getServerClient();
  // #428: admins keep their Sekretariat redirects; a game's creator gets the
  // player-facing /games/[id]/rediger flow. Gate up front so every redirect
  // below can branch on the actor.
  const ctx = await requireAdminOrCreator(supabase, gameId);
  const { userId } = ctx;
  const editBase = ctx.isAdmin
    ? `/admin/games/${gameId}/edit`
    : `/games/${gameId}/rediger`;
  const detailBase = ctx.isAdmin
    ? `/admin/games/${gameId}`
    : `/games/${gameId}`;

  // #2322: a scheduled game is edited one part at a time, and a saved part
  // lands on the overview. The list is fixed (`isEditSection`), so the value
  // never steers the redirect anywhere else.
  const rawSection = formData.get('edit_section');
  const editSection =
    mode === 'update_scheduled' && isEditSection(rawSection) ? rawSection : null;

  // The stored row, read before the payload (#2433): its club decides whether
  // the roster is optional. Mode-lock: spillmodusen kan ikke endres etter at
  // spillet har forlatt 'draft' — game_mode sammenlignes under, etter
  // payloaden. mode_config leses med: den lagrede JSONB-en kan bære nøkler
  // skjemaet ikke eier (cup-generatorens `team_strokes_override`), og de skal
  // overleve lagringen — se editedModeConfig under (#1677, #2625).
  // #2480: the stored tee-off, course and tee too, so a save that moves a
  // scheduled round can tell the group (and say whether the course changed).
  const { data: existing, error: existingError } = await supabase
    .from('games')
    .select(
      'status, game_mode, mode_config, is_round_card, tournament_id, league_round_id, source_game_id, group_id, scheduled_tee_off_at, timezone, course_id, tee_box_id, prizes, created_by, hole_from, hole_to, registration_cap, signup_deadline, tournaments(status)',
    )
    .eq('id', gameId)
    .maybeSingle();
  // Error ≠ absence (#1445): a transient query failure throws to the route's
  // error boundary (retryable) instead of telling the admin the game is not
  // editable. Only a genuine 0-row result keeps the not_editable redirect.
  if (existingError) {
    console.error('[updateGame] existing-game fetch failed', {
      gameId,
      error: existingError,
    });
    throw existingError;
  }
  if (!existing) {
    redirect({ href: `${detailBase}?error=not_editable`, locale });
  }
  // #3174: a cup group's scorecard and its matches are set up from the cup. This
  // form writes one game, clears the card's teams and knows nothing of the rest.
  const lock = bundleLock(existing);
  if (lock) redirect({ href: `${detailBase}?error=${lock}`, locale });
  // The club this save writes to games.group_id (#2433, søsken-funn fra
  // #2439). Only the wizard's FormDataInputs renders <input name="group_id">,
  // always (also empty), so the field's presence is the signal — never mode,
  // isAdmin or status: GameForm posts drafts to these actions too, and must
  // not clear their club.
  let savedGroupId: string | null = existing.group_id;
  if (formData.has('group_id')) {
    const rawGroupId = String(formData.get('group_id') ?? '').trim();
    if (rawGroupId === '') {
      // Switched away from Klubb-turnering.
      savedGroupId = null;
    } else if (rawGroupId !== (existing.group_id ?? '')) {
      // A new club is checked like at create: member and not expired.
      savedGroupId = await resolveGameClubId(supabase, userId, rawGroupId);
    }
    // Unchanged: kept without a new check. #2439 lets a global admin who is
    // not a member resume another club's draft, and the club may have
    // expired since; the DB trigger only checks a group_id that changes.
  }

  const payloadMode = mode === 'save_draft' ? 'draft' : 'publish';
  // #2433: a club tournament publishes without players (members sign up
  // themselves). The club signal is the DB row, never a form field.
  const clubScoped = isClubTournament({
    groupId: savedGroupId,
    tournamentId: existing.tournament_id,
  });
  // #2460: «Gjenta hver uke» only for a standalone round, judged from the
  // stored links (canRepeatWeekly). The DB CHECK backs the cup, league and
  // derived parts; the club part lives only here.
  const repeatAllowed = canRepeatWeekly({
    tournamentId: existing.tournament_id,
    leagueRoundId: existing.league_round_id,
    sourceGameId: existing.source_game_id,
    groupId: savedGroupId,
    teeOffNow: formData.get('tee_off_now') === '1',
    isKnockoutBall: isKnockoutBall(existing.mode_config),
    gameMode: String(formData.get('game_mode') ?? ''),
  });
  // #2451: start times per flight only for a standalone round, judged from
  // the stored links like repeatAllowed: a cup match, a league round and a
  // derived game keep null.
  const links = {
    tournamentId: existing.tournament_id,
    leagueRoundId: existing.league_round_id,
    sourceGameId: existing.source_game_id,
  };
  const teeIntervalAllowed = isStandaloneRound(links);
  // #3198: a cup day's own stretch is kept, whatever the form posted.
  const holeRule = storedRoundHoles(existing, existing.game_mode as GameMode, links);
  const payloadOpts = {
    clubScoped,
    repeatAllowed,
    teeIntervalAllowed,
    holeRule,
    nineHoles: await postedNineHoles(supabase, formData, holeRule),
  };
  let payload = buildGameInsertPayload(formData, payloadMode, payloadOpts);
  // #3174: the form has no player part for a round that matches read (`EditNav.playersLocked`).
  if (payload.errorCode && mode === 'update_scheduled') {
    const host = await hasMatchesOnIt(getAdminClient(), gameId).catch(readFailed);
    if (host === undefined) return { error: 'db_game' };
    if (host) payload = buildGameInsertPayload(formData, payloadMode, { ...payloadOpts, rosterLocked: true });
  }

  if (payload.errorCode) {
    return { error: payload.errorCode };
  }

  // #2570: publishing a draft with only guests is refused, the same rule as
  // the wizard's gate and the create action (guestOnlyRoster). Editing an
  // already scheduled round is left alone (the issue is about the wizard).
  if (mode === 'publish') {
    const playerIds = payload.players.map((p) => p.user_id);
    const verdict = guestOnlyRoster({
      playerIds,
      guestIds: await findGuestIds(playerIds),
      inviteEmailCount: parseInviteEmailList(formData.getAll('invite_email')).length,
    });
    if (verdict === 'block') {
      return { error: 'only_guests' };
    }
  }

  // Tee-off (resolveTeeOffForSave, one home with the create action): required
  // when publishing a draft or editing a scheduled game, optional in a draft,
  // and never more than the grace in the past for a live row (#902). «Nå»
  // (#2463) publishes a draft with the server's clock; a scheduled game never
  // offers it, so a posted `tee_off_now` there is refused.
  // #3099: the clock is the round's own zone; the form's `timezone` (the
  // device's) is for a new round only.
  const rawTeeOff = String(formData.get('scheduled_tee_off_at') ?? '').trim();
  // #3174: a cup match made without a time is saved without one. A round with
  // matches on it gets its first time from «Flytt runden», not from here.
  const staysWithoutTime = mode === 'update_scheduled' && existing.scheduled_tee_off_at == null && rawTeeOff === '';
  const teeOff = resolveTeeOffForSave({
    raw: rawTeeOff,
    now: formData.get('tee_off_now') === '1',
    mode: mode === 'save_draft' || staysWithoutTime ? 'draft' : mode,
    zone: resolveTimeZone(existing.timezone),
  });
  if (!teeOff.ok) {
    return { error: teeOff.error };
  }
  const scheduledTeeOffAt = teeOff.ok ? teeOff.iso : null;
  // #2482 (U13): the signup deadline lies before the tee-off. Checked here,
  // where both are known: one save can move them both.
  if (signupDeadlineAfterTeeOff(payload.signup_deadline, scheduledTeeOffAt)) {
    return { error: 'signup_deadline_after_tee_off' };
  }
  // #3199: compared as the form shows it, which has no seconds.
  const local = (iso: string | null) => (iso ? formatOsloDateTimeLocal(iso) : '');
  const deadlineMoved = local(payload.signup_deadline) !== local(existing.signup_deadline);
  if (
    (mode === 'publish' || (mode === 'update_scheduled' && deadlineMoved)) &&
    signupDeadlinePassed(payload.signup_deadline)
  ) {
    return { error: 'signup_deadline_passed' };
  }
  // Side-tournament config (parsed up front; persisted below only if the row
  // is still in an editable state).
  const sideResult = parseSideTournamentFromFormData(formData, sideTournamentRange(holeRule, payload.hole_range));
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

  // #1051: premiebord. Beskjæres til gyldige slott for modusen + LD/CTP-counts
  // — et format-bytte i edit (draft) dropper foreldreløse plasseringspremier.
  const prizes = parsePrizesFromFormData(formData, {
    hasPodium: !isMatchplayFamily(payload.game_mode),
    ldCount: sideLdCount,
    ctpCount: sideCtpCount,
  });

  // Mode-lock (existing read above): a published/scheduled row already has
  // game_players matching its mode, and the admin should see an explicit
  // error, not the general not_editable flow.
  if (
    existing.status !== 'draft' &&
    existing.game_mode !== payload.game_mode
  ) {
    return { error: 'mode_locked_after_publish' };
  }

  // #3199: a draft switches only to a format that is on, the same check as at
  // create. A game that already has the format can still be saved after the
  // format is turned off.
  if (
    existing.game_mode !== payload.game_mode &&
    !(await isValidActiveGameMode(payload.game_mode))
  ) {
    return { error: 'invalid_game_mode' };
  }

  // #3199: the form builds the whole minicup setup from two choices. A stored
  // setup this build cannot read (written by a newer one) would come back as
  // the default draw, so the save stops instead.
  if (
    existing.game_mode === 'mini_cup' &&
    payload.game_mode === 'mini_cup' &&
    readMiniCupConfig(existing.mode_config) === null
  ) {
    return { error: 'mini_cup_setup_unreadable' };
  }
  // #3209: the same for a round with new teams along the way.
  if (
    existing.game_mode === 'mixed_round' &&
    payload.game_mode === 'mixed_round' &&
    readMixedRoundConfig(existing.mode_config) === null
  ) {
    return { error: 'mixed_round_setup_unreadable' };
  }

  // #2210: the roster is saved as a diff, not «delete everything, insert the
  // form». Other surfaces own state on these rows — paid (Betaling),
  // accepted, withdrawn, signup source, flights from the Flights section or
  // the cup draw — and players sign up or leave while the form is open. The
  // snapshot is read before games.update so the cup lock below can stop the
  // save before anything is written. The compensation takes a patched row's
  // seat and tee from here; a removed row comes back from the delete's own
  // answer. Error ≠ absence (#1445): a failed read throws.
  const { data: priorRoster, error: priorRosterError } = await supabase
    .from('game_players')
    .select('*')
    .eq('game_id', gameId)
    .returns<Tables<'game_players'>[]>();
  if (priorRosterError) {
    console.error('[updateGameInternal] roster read failed', {
      gameId,
      error: priorRosterError,
    });
    throw priorRosterError;
  }
  const priorRosterRows = priorRoster ?? [];

  // #3105: a player's own tee must be one the (new) course lists; the
  // database refuses a tee from another course. Read only when the form gives
  // someone a tee. A changed course sends every stored tee back to the round's
  // (`courseChanged` in the plan).
  const courseChanged = existing.course_id !== payload.course_id;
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
      console.error('[updateGameInternal] course tees read failed', { gameId, error: teesError });
      throw teesError;
    }
    courseTeeIds = new Set((tees ?? []).map((t) => t.id));
  }

  // #3199, #3209: the form lists the players in no fixed order, so a free seat
  // in a format with four seats stays free here. The start gives them out, in
  // one order.
  const drawnSeats =
    payload.game_mode === 'mini_cup' || payload.game_mode === 'mixed_round'
      ? sentSeats(formData)
      : null;
  const isFreeSeat = (id: string) => drawnSeats !== null && !drawnSeats.has(id);
  const desiredRoster: DesiredRosterRow[] = payload.players.map((p) => ({
    user_id: p.user_id,
    team_number: isFreeSeat(p.user_id) ? null : p.team_number,
    flight_number: isFreeSeat(p.user_id) ? null : p.flight_number,
    tee_gender: formTeeGender(formData, p.user_id),
    tee_box_id: formPlayerTeeBox(formData, p.user_id, payload.tee_box_id, courseTeeIds),
  }));
  const loadedRoster = parseLoadedRoster(formData);
  // #1009: guest rows go in via service-role — the invite-eligibility guard
  // (0115) blocks a non-admin organiser's client insert of a guest. Only
  // rows the plan inserts need the lookup.
  const guestIds = await findGuestIds(
    plannedInsertIds(priorRosterRows, desiredRoster, loadedRoster),
  );
  // Audit 20.11 (0251): the same rule as createGameInternal. A guest the
  // plan adds goes in with the service role, so a non-admin's guest is
  // checked here: one they made, or one already in a round of their own.
  if (!ctx.isAdmin && guestIds.size > 0) {
    let foreignGuests: Set<string>;
    try {
      foreignGuests = await findForeignGuestIds(userId, [...guestIds]);
    } catch (lookupError) {
      console.error('[updateGameInternal] guest lookup failed', lookupError);
      foreignGuests = guestIds;
    }
    if (foreignGuests.size > 0) {
      return { error: 'db_players' };
    }
  }
  const plan = planRosterEdit({
    prior: priorRosterRows,
    desired: desiredRoster,
    loaded: loadedRoster,
    modeChanged: existing.game_mode !== payload.game_mode,
    formOwnsFlight: formOwnsFlight(payload.game_mode),
    courseChanged,
    actorUserId: userId,
    guestIds,
    nowIso: new Date().toISOString(),
  });

  // Cup lock (#2210 D5): in a cup match only an admin may change who plays
  // whom here — the same rule as «Styr spillere» (#1937/#1814). Without it
  // the diff would be a new way to add players to a cup match. Tee-off, name,
  // tee category and flight stay editable; a save that only moves the tee-off
  // plans no roster change at all. Loose `!= null`: a row without the column
  // means «not a cup».
  if (existing.tournament_id != null && !ctx.isAdmin && touchesCupRoster(plan)) {
    return { error: 'cup_roster_locked' };
  }

  // #3174: other matches read this round's strokes («Splittet cup-dag»). This
  // save writes one row, so what they share with the round is not changed here.
  // `isTeeOffMove` leaves out a first time, which would split them too.
  const changesTime =
    (existing.scheduled_tee_off_at == null) !== (scheduledTeeOffAt == null) ||
    isTeeOffMove(existing.scheduled_tee_off_at, scheduledTeeOffAt);
  // Only the finished cup: a draft cup's ordinary match still gets its time here.
  if (changesTime && cupTimeLock(existing) === 'finished_cup_time') {
    return { error: 'finished_cup_time' };
  }
  const changesShared =
    changesTime ||
    courseChanged ||
    existing.tee_box_id !== payload.tee_box_id ||
    touchesCupRoster(plan) ||
    plan.updates.some((u) => 'tee_gender' in u.patch || 'tee_box_id' in u.patch || 'flight_number' in u.patch);
  if (existing.tournament_id != null && changesShared) {
    const host = await hasMatchesOnIt(supabase, gameId).catch(readFailed);
    if (host !== false) return { error: host ? 'bundle_host_locked' : 'db_game' };
  }

  // #2482 (U12): a cap below the seats taken is refused; nobody is put off
  // the list. Only a scheduled round has signups to count. The players this
  // same save removes give their seats back first (`seatsFreedByPlan`). A cap
  // this save sets or lowers must also hold the players it adds, where everyone
  // plays alone; one left as it is does not stop the organiser from adding past
  // it (U3).
  if (payload.registration_cap != null && existing.status === 'scheduled') {
    const { team_size } = payload.mode_config as { team_size?: number };
    const seatTeamSize = registrationSeatTeamSize(payload.game_mode, team_size);
    const held = await seatsHeld(gameId, seatTeamSize);
    const lowersCap = payload.registration_cap < (existing.registration_cap ?? Infinity);
    const heldAfter =
      held -
      seatsFreedByPlan(priorRosterRows, plan.deletes, seatTeamSize) +
      (lowersCap && seatTeamSize === 1 ? plan.inserts.length : 0);
    if (heldAfter > payload.registration_cap) {
      return { error: 'registration_cap_below_held', held: heldAfter };
    }
  }

  // Optimistic lock: only update if the row's current status matches the
  // mode's allowed starting state. Prevents accidental status transitions
  // when admin has another tab open (e.g. draft was already published).
  const allowedFromStatus = mode === 'update_scheduled' ? 'scheduled' : 'draft';
  // #2451: the start times as they stand, read before the save so a player
  // whose time the new teams, flights or interval move hears it. Only for a
  // scheduled round that keeps its tee-off: a moved round tells the group
  // through game_moved (with each player's own time), never twice.
  const teeOffMoved = isTeeOffMove(existing.scheduled_tee_off_at, scheduledTeeOffAt);
  const teeTimesBefore =
    mode === 'update_scheduled' && !teeOffMoved ? await readTeeTimeSnapshot(gameId) : null;
  const nextStatus = mode === 'publish' ? 'scheduled' : allowedFromStatus;

  const { data: updated, error: updateError } = await supabase
    .from('games')
    .update({
      name: payload.name,
      course_id: payload.course_id,
      tee_box_id: payload.tee_box_id,
      scheduled_tee_off_at: scheduledTeeOffAt,
      // #2483: a moved round gets the organiser's evening status again, the
      // evening before its new day. The same rule as the move notice below
      // (`isTeeOffMove`), in the same write as the new time. #2450: so do the
      // players' reminders.
      ...(isTeeOffMove(existing.scheduled_tee_off_at, scheduledTeeOffAt)
        ? { organizer_evening_notice_sent_at: null, player_evening_reminder_sent_at: null }
        : {}),
      // #2258: same draft/scheduled gating as the tee-off (status filter below).
      start_type: payload.start_type,
      // #3198: «Hull». All three columns: no trigger helps an UPDATE (0274).
      ...holeColumns(payload.hole_range),
      hcp_allowance_pct: payload.hcp_allowance_pct,
      require_peer_approval: payload.require_peer_approval,
      // game_mode + mode_config skrives med samme optimistic-lock-mønster
      // (status-eq under) som de andre feltene. Mode-lock-guarden over har
      // allerede avvist mode-bytte for ikke-draft spill, så denne raden
      // skriver kun samme verdi når status er scheduled — best-ball-rader
      // beholder sin config og draft-rader kan fritt veksle mode.
      //
      // #1677: skjemaet bygger mode_config fra bunnen av, så en rå skriving
      // slettet nøkler ingen skjemafelt eier — arrangørens lag-slag på en
      // cup-greensome forsvant ved hver lagring. Helperen bærer akkurat de
      // nøklene over (og bare når modusen er den samme). #2625: et utkast
      // som bytter format, stemples som det nye spillet det er.
      game_mode: payload.game_mode,
      mode_config: editedModeConfig(existing.mode_config, payload.mode_config),
      // #199: self-påmelding-akser. Følger samme optimistic-lock-mønster
      // som de andre feltene — kun skrivbar mens status fortsatt er
      // draft/scheduled (filteret nedenfor blokkerer writes etter start).
      registration_mode: payload.registration_mode,
      registration_type: payload.registration_type,
      // #369: kun satt til true når registration_mode = 'manual_approval' +
      // checkbox er avhuket — gamePayload.ts force-false ellers.
      let_friends_skip_gate: payload.let_friends_skip_gate,
      // #2482: «Plasser og frist». Same optimistic lock on status as above.
      registration_cap: payload.registration_cap,
      signup_deadline: payload.signup_deadline,
      waitlist_enabled: payload.waitlist_enabled,
      // #1049: startkontingent + betalingsmåte. Informativ — samme draft/
      // scheduled-gating som feltene over (optimistic-lock på status nedenfor).
      entry_fee_kr: payload.entry_fee_kr,
      payment_link: payload.payment_link,
      // #1051: premiebord (jsonb) — samme draft/scheduled-gating (optimistic-
      // lock på status under). Beskjært til gyldige slott for modus + counts.
      prizes,
      // score_visibility is implicitly gated by the .eq('status', allowedFromStatus)
      // filter below — it only writes when the row is still draft/scheduled.
      // If status flipped to active/finished between form-render and submit,
      // the entire update is rejected by the optimistic-lock, so the field
      // can't be silently overwritten post-start.
      score_visibility: payload.score_visibility,
      // Side-tournament fields use the same gating: the .eq('status',
      // allowedFromStatus) filter below blocks writes once the game has
      // started, matching the lock-mønster used for score_visibility.
      side_tournament_enabled: sideEnabled,
      side_ld_count: sideLdCount,
      side_ctp_count: sideCtpCount,
      // #2283 — the hole per slot, same status gating. null when the toggle is
      // off or no slot has one. The generated type says number[], the column
      // also holds a null element for a slot without a hole.
      side_ld_holes: sideLdHoles as number[] | null,
      side_ctp_holes: sideCtpHoles as number[] | null,
      // v1.2.0 — side_disabled_categories følger samme lock-mønster: write
      // bare når status fortsatt er draft/scheduled (optimistic-lock under).
      // Parseren garanterer tomt array når sideEnabled er false.
      side_disabled_categories: sideDisabledCategories,
      // #2433: set by the action itself (above), from the DB row or the
      // wizard's checked field, never from GameForm state.
      group_id: savedGroupId,
      // #2460: posted by the wizard's mirror or GameForm's switch; false when
      // the round may not repeat (repeatAllowed above) or the switch is off.
      repeat_weekly: payload.repeat_weekly,
      // #2450: posted by the wizard's mirror or GameForm's; on when the field
      // is missing (an older client), the column's default.
      evening_reminder: payload.evening_reminder,
      // #2451: posted by the wizard's mirror or GameForm's; null when the
      // round may not have start times (teeIntervalAllowed above).
      tee_interval_minutes: payload.tee_interval_minutes,
      // #2479: the named teams with players; {} when no team has a name.
      team_names: payload.team_names,
      status: nextStatus,
      // started_at is intentionally not touched — only D5's "Start runden nå"
      // flow transitions out of 'scheduled'.
    })
    .eq('id', gameId)
    .eq('status', allowedFromStatus)
    .select('id')
    .maybeSingle();

  // Error ≠ absence (#1445). The .maybeSingle() swap is the fix here: with
  // .single(), an optimistic-lock miss (status flipped in another tab → 0 rows
  // matched) surfaced as a PGRST116 *error*, indistinguishable from a real DB
  // failure. Now a lock miss is a clean 0-row result and keeps the
  // not_editable bounce; a genuine failure throws to the error boundary.
  if (updateError) {
    // #3019: the word filter or the 120-character cap (0259) is the
    // organiser's to fix, so it goes back to the form with its message.
    const guard = textGuardError(updateError);
    if (guard) return { error: guard };
    // #3199: a ball in a knockout keeps its rules. The form has no field for
    // them, so this only answers a save that still carries other values.
    if (isKnockoutBallLocked(updateError)) return { error: 'knockout_setup_locked' };
    console.error('[updateGame] game update failed', {
      gameId,
      error: updateError,
    });
    throw updateError;
  }
  if (!updated) {
    // Optimistic-lock filter excluded the row (status flipped under us). Bounce
    // to the detail page; the user sees the current state and the
    // not_editable banner.
    redirect({ href: `${detailBase}?error=not_editable`, locale });
  }

  // Audit 20.11 (p11): the sponsor logos this save replaced go now, after the
  // new prizes are stored, never while the form is open. Best-effort.
  await removeReplacedSponsorLogos({
    gameId,
    before: existing.prizes,
    after: prizes,
    ownerIds: [existing.created_by, userId],
  });

  const rosterWrite = await writeRosterPlan(
    supabase,
    gameId,
    plan,
    guestIds,
    priorRosterRows,
    courseChanged ? existing.course_id : null,
  );
  // #2445: a draft notified nobody, so publishing sends the roster its
  // `invite` notice, the draft's players included. Who gets one lives in
  // notifyRosterInvites. It runs even when the roster write failed:
  // games.update has already made the game `scheduled`, and the next save runs
  // as update_scheduled, which notifies only its own inserts. It reads the
  // roster as the compensation left it and skips anyone already invited.
  // Best-effort: neither a throw nor a refusal stops the save.
  if (mode === 'publish') {
    try {
      const notified = await notifyRosterInvites({ gameId, inviterUserId: userId });
      if (!notified.ok) {
        console.error('[updateGameInternal] roster invites failed', {
          gameId,
          reason: notified.reason,
        });
      }
    } catch (error) {
      console.error('[updateGameInternal] roster invites failed', { gameId, error });
    }

    // #2445 (orchestrator's decision 03.10): the e-mail invitations made while
    // the game was a draft were held, and go out now, once. Same placement and
    // same reason as the notices above: the game is already `scheduled` even
    // when the roster write failed, and update_scheduled never sends them.
    // The wizard's own addresses are skipped: sendPublishInvites below mails
    // those itself, and it only runs when the roster write went through.
    // Best-effort: neither a throw nor a failed mail stops the publish.
    const skipEmails =
      rosterWrite.ok && existing.tournament_id == null
        ? parseInviteEmailList(formData.getAll('invite_email'))
        : [];
    try {
      const held = await sendHeldGameInvites({ gameId, skipEmails });
      if (held.failed > 0) {
        console.error('[updateGameInternal] held invites failed', {
          gameId,
          failed: held.failed,
        });
      }
    } catch (error) {
      console.error('[updateGameInternal] held invites failed', { gameId, error });
    }
  }

  // #2480: a scheduled round with a new tee-off tells the group when the
  // organiser left «Si fra til gjengen» on. Only a real change counts (the
  // stored instant, not the field, `isTeeOffMove`), and players added in this
  // save get their invite instead: they never had an old time. A draft
  // (save_draft) and a publish tell nobody they moved. It runs before the
  // roster check for the same reason as the publish notices above:
  // games.update has already stored the new time even when the roster write
  // failed, and a retry would see no change. Best-effort: never stops the save.
  if (
    mode === 'update_scheduled' &&
    isTeeOffMove(existing.scheduled_tee_off_at, scheduledTeeOffAt) &&
    formData.get('notify_moved') === '1'
  ) {
    await notifyGameMoved({
      gameId,
      actorUserId: userId,
      teeOffAt: scheduledTeeOffAt!,
      courseChanged:
        existing.course_id !== payload.course_id || existing.tee_box_id !== payload.tee_box_id,
      excludeUserIds: plan.inserts.map((r) => r.user_id),
    });
  }

  // #2451: the players whose own start time moved in this save. Read after
  // the roster write, also a failed one, so it compares what is stored; the
  // players added in this save get their invite instead (`teeTimeChanges`
  // only counts players who were there before). Best-effort.
  await notifyTeeTimeChanged({ gameId, actorUserId: userId, before: teeTimesBefore });

  if (!rosterWrite.ok) {
    // Audit 20.11 (p11): games.update has already committed (name, time,
    // format), so the cached game must go here too, or the pages keep showing
    // the game as it was before this save.
    expireGameCache(gameId);
    if (rosterWrite.started) {
      redirect({ href: `${detailBase}?error=not_editable`, locale });
    }
    // The game itself is saved, so the form starts over with what is stored: a
    // draft on «Klar?», where the wizard's buttons are (#1385), a scheduled
    // round in the part that was open.
    const open = mode !== 'update_scheduled' ? '&step=5' : editSection ? `&del=${editSection}` : '';
    const error = rosterWrite.isInOtherBall ? KNOCKOUT_PLAYER_TWICE : 'db_players';
    redirect({ href: `${editBase}?error=${error}${open}`, locale });
  }

  // A scheduled game: best-effort notify for players who are NEW on the roster
  // (inserted by this save). The caller is skipped; players who stayed got
  // their notice when they were first added or when the game was published.
  // Not notifyRosterInvites: it would also notify players who signed up
  // through the link. Promise.allSettled keeps one failed notify from
  // affecting the redirect. #1009: guests are not notified (no inbox).
  const newPlayerIds =
    mode === 'update_scheduled'
      ? plan.inserts
          .map((r) => r.user_id)
          .filter((id) => id !== userId && !guestIds.has(id))
      : [];
  if (newPlayerIds.length > 0) {
    await Promise.allSettled(
      newPlayerIds.map((recipientUserId) =>
        notifyInvitedToGame({
          recipientUserId,
          gameId,
          inviterUserId: userId,
        }),
      ),
    );
  }


  // #2321: a resumed draft's «Inviter på e-post» addresses go out on publish,
  // through the same core as the game page's form, gated by
  // `requireAdminOrCreator` above. A failed address only adds the warning.
  let invitesFailed = false;
  if (mode === 'publish' && existing.tournament_id == null) {
    const emails = parseInviteEmailList(formData.getAll('invite_email'));
    if (emails.length > 0) {
      const { failed } = await sendPublishInvites({
        client: supabase,
        gameId,
        inviterUserId: userId,
        inviterName: ctx.name,
        isAdmin: ctx.isAdmin,
        emails,
      });
      invitesFailed = failed > 0;
    }
  }

  expireGameCache(gameId);
  // #2482: a save can free seats (a removed player, a higher cap, the waiting
  // list turned on); the first on the list gets each. Never throws, and does
  // nothing on a round without a list.
  await promoteWaitlist(gameId);
  if (invitesFailed) {
    redirect({
      href: ctx.isAdmin
        ? `${detailBase}?status=scheduled&error=invites_failed`
        : `/games/${gameId}/spillere?error=invites_failed`,
      locale,
    });
  }
  if (editSection) {
    redirect({ href: `${editBase}?status=updated`, locale });
  }
  // #2458: a published draft lands on the receipt, as a new game does,
  // replacing the wizard in the history. A cup match's draft keeps its
  // redirect: the cup is where it belongs.
  if (mode === 'publish' && existing.tournament_id == null) {
    redirect({ href: `/games/${gameId}/klar`, locale }, 'replace');
  }
  redirect({ href: `${detailBase}?status=${mode === 'publish' ? 'scheduled' : 'updated'}`, locale });
}

type RequestClient = Awaited<ReturnType<typeof getServerClient>>;

/**
 * #2482 (U12): the seats the active roster holds, by the count the seat claim
 * uses (`registration_seats_held`, service role only). A failed count throws
 * to the route's error boundary rather than letting a cap through unchecked.
 */
async function seatsHeld(gameId: string, seatTeamSize: number): Promise<number> {
  const { data, error } = await getAdminClient().rpc('registration_seats_held', {
    p_game_ids: [gameId],
    p_seat_team_sizes: [seatTeamSize],
  });
  if (error) {
    console.error('[updateGame] seat count failed', { gameId, error });
    throw error;
  }
  return data?.[0]?.seats ?? 0;
}

/**
 * #3105: takes everyone in the round off the tees of a course it has left. The
 * course is saved before the roster, so a roster write that failed can leave a
 * player on one, and the start would work out the handicap from it.
 */
async function clearTeesOfCourse(
  admin: ReturnType<typeof getAdminClient>,
  gameId: string,
  courseId: string,
): Promise<{ error: { message: string } | null }> {
  const { data: tees, error } = await admin.from('tee_boxes').select('id').eq('course_id', courseId);
  if (error || tees.length === 0) return { error };
  return admin
    .from('game_players')
    .update({ tee_box_id: null })
    .eq('game_id', gameId)
    .in('tee_box_id', tees.map((tee) => tee.id));
}

/**
 * #2210: writes a roster plan — updates, then inserts, then deletes — and
 * asserts every write hit the rows it meant to (trap 2, `affectedRows.ts`).
 *
 * Compensation (trap 5, replaces the #907 rollback): games.update has already
 * committed, so on any failure this takes back what the database says this call
 * wrote (#3199), and clears one thing it did not write. Via service-role:
 * - a patched row gets the patch's columns back: team_number, flight_number,
 *   tee_gender and tee_box_id, those of them that the patch had. Never the
 *   handicap, which the start may have worked out in between.
 * - an added row is deleted.
 * - a removed row is put back whole, as it was when it went, after that.
 * - when the course changed, a tee from the old course is cleared on every row
 *   in the round, also those this call never wrote.
 * A write whose answer was lost is not taken back: there is no telling whether
 * it landed. #2607: an existing row is never deleted and
 * re-inserted — deleting a captain's seat fires the trigger in 0229, which takes
 * the captain's guests along, and the re-insert would bring back only the
 * captain. A double failure is logged — the organiser sees db_players and can
 * try again.
 */
async function writeRosterPlan(
  supabase: RequestClient,
  gameId: string,
  plan: RosterEditPlan,
  guestIds: ReadonlySet<string>,
  priorRows: Tables<'game_players'>[],
  /** The course the round left in this save, or null when it stayed. */
  leftCourseId: string | null,
): Promise<{ ok: true } | { ok: false; started: boolean; isInOtherBall: boolean }> {
  // #3105: the course is already saved, so a restore puts nobody back on a tee
  // from the old course. 0266 refuses that row, and the others with it.
  const onSavedCourse = (r: Tables<'game_players'>) =>
    leftCourseId ? { ...r, tee_box_id: null } : r;
  const priorById = new Map(priorRows.map((r) => [r.user_id, onSavedCourse(r)]));
  // What the database says this save wrote. Seats are taken back from these alone:
  // a player may have signed up or withdrawn since the roster was read.
  const patched = new Set<string>();
  const added: string[] = [];
  let removed: Tables<'game_players'>[] = [];
  try {
    // Existing rows keep every column the form does not own. Creator and
    // admin both hold UPDATE on the roster (0071 «creator update», 0092);
    // guard_game_players_self_update lets the creator through on other rows
    // and on their own team/flight (0168). Rows never pass the 0115 insert
    // guard again, so a stranger who signed up via the link is no blocker.
    const updateResults = await Promise.all(
      plan.updates.map(({ user_id, patch }) =>
        supabase
          .from('game_players')
          .update(patch)
          .eq('game_id', gameId)
          .eq('user_id', user_id)
          .select('user_id'),
      ),
    );
    for (const row of updateResults.flatMap((res) => res.data ?? [])) patched.add(row.user_id);
    updateResults.forEach((res, i) =>
      expectOne(res, `[updateGameInternal] roster update ${plan.updates[i].user_id}`),
    );

    const rows = plan.inserts.map((r) => ({ ...r, game_id: gameId }));
    const regularRows = rows.filter((r) => !guestIds.has(r.user_id));
    const guestRows = rows.filter((r) => guestIds.has(r.user_id));
    if (regularRows.length > 0) {
      const inserted = expectAffected(
        await supabase.from('game_players').insert(regularRows).select('user_id'),
        '[updateGameInternal] roster insert',
      );
      added.push(...inserted.map((r) => r.user_id));
      if (inserted.length !== regularRows.length) {
        throw new Error(
          `[updateGameInternal] roster insert: expected ${regularRows.length} rows, got ${inserted.length}`,
        );
      }
    }
    if (guestRows.length > 0) {
      const inserted = expectAffected(
        await getAdminClient()
          .from('game_players')
          .insert(guestRows)
          .select('user_id'),
        '[updateGameInternal] guest roster insert',
      );
      added.push(...inserted.map((r) => r.user_id));
      if (inserted.length !== guestRows.length) {
        throw new Error(
          `[updateGameInternal] guest roster insert: expected ${guestRows.length} rows, got ${inserted.length}`,
        );
      }
    }

    if (plan.deletes.length > 0) {
      removed = expectAffected(
        await supabase
          .from('game_players')
          .delete()
          .eq('game_id', gameId)
          .in('user_id', plan.deletes)
          .select('*'),
        '[updateGameInternal] roster delete',
      );
      if (removed.length !== plan.deletes.length) {
        throw new Error(
          `[updateGameInternal] roster delete: expected ${plan.deletes.length} rows, got ${removed.length}`,
        );
      }
    }
    return { ok: true };
  } catch (err) {
    console.error('[updateGameInternal] roster write failed', err);
    const admin = getAdminClient();
    const undo: PromiseLike<{ error: { message: string } | null }>[] = plan.updates
      .filter(({ user_id }) => patched.has(user_id))
      .flatMap(({ user_id, patch }) =>
        // The columns of the patch and no others: a start that landed in between
        // has worked out the handicaps. It read the roster at its top, so as a
        // rule before the patch, and the tee that goes back is the one it used.
        undoRosterPatches(patch, priorById.get(user_id)!).map((back) =>
          admin.from('game_players').update(back).eq('game_id', gameId).eq('user_id', user_id),
        ),
      );
    if (added.length > 0) {
      undo.push(
        admin
          .from('game_players')
          .delete()
          .eq('game_id', gameId)
          .in('user_id', added),
      );
    }
    if (leftCourseId) undo.push(clearTeesOfCourse(admin, gameId, leftCourseId));
    const results = await Promise.all(undo);
    if (removed.length > 0) {
      // The rows as they were when they went, handicap and all. One that is
      // there again by now is left as it is. After the added rows are out, since
      // the round may have no room for both.
      results.push(
        await admin
          .from('game_players')
          .upsert(removed.map(onSavedCourse), { onConflict: 'game_id,user_id', ignoreDuplicates: true }),
      );
    }
    for (const { error } of results) {
      if (error) console.error('[updateGameInternal] roster rollback failed', error);
    }
    // #3199: the round may have started while this save ran.
    return {
      ok: false,
      started: isMiniCupRosterLocked(err) || (await gameHasStarted(supabase, gameId)),
      isInOtherBall: isKnockoutPlayerTwice(err),
    };
  }
}
