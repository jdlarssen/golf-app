import { acceptedAtForActor } from './participantAcceptance';

/**
 * #2210 — an edit of a draft or scheduled game writes only the roster changes
 * the form actually made.
 *
 * Before this module the edit action deleted the whole roster and re-inserted
 * `game_id, user_id, team_number, flight_number, tee_gender` for everyone the
 * form sent. Every column other surfaces own was lost on each save: paid
 * (Betaling), accepted (the player's own confirmation), withdrawn, signup
 * source, and the flight split the Flights section or the cup draw had set.
 * Players who signed up while the form was open were deleted, and players who
 * left were put back.
 *
 * The planner is pure (no Supabase import), in the style of `modeConfigEdit.ts`.
 * The action reads the roster, plans, then writes updates, inserts and deletes.
 */

export type RosterTeeGender = 'mens' | 'ladies' | 'juniors';

/** A roster row as it stands in the DB right before the write. */
export type PriorRosterRow = {
  user_id: string;
  team_number: number | null;
  flight_number: number | null;
  tee_gender: RosterTeeGender;
  /** #3105: the player's own tee; null or absent = the round's. */
  tee_box_id?: string | null;
};

/** A row the form asks for. `tee_gender: null` = the form sent no category. */
export type DesiredRosterRow = {
  user_id: string;
  team_number: number | null;
  flight_number: number | null;
  tee_gender: RosterTeeGender | null;
  /**
   * #3105: a tee id = this player's own tee, `null` = the round's tee,
   * `undefined` = the form sent nothing (the stored tee stands).
   */
  tee_box_id?: string | null;
};

/** The only columns a patch may carry. Everything else belongs to other flows. */
export type RosterPatch = {
  team_number?: number | null;
  flight_number?: number | null;
  tee_gender?: RosterTeeGender;
  tee_box_id?: string | null;
};

export type RosterInsertRow = {
  user_id: string;
  team_number: number | null;
  flight_number: number | null;
  tee_gender: RosterTeeGender;
  tee_box_id: string | null;
  course_handicap: null;
  accepted_at: string | null;
};

export type RosterEditPlan = {
  updates: { user_id: string; patch: RosterPatch }[];
  inserts: RosterInsertRow[];
  deletes: string[];
};

export type RosterEditInput = {
  prior: readonly PriorRosterRow[];
  desired: readonly DesiredRosterRow[];
  /**
   * The ids the form was opened with (`roster_loaded_ids`), or `null` when the
   * form did not say (a tab opened before this shipped).
   */
  loaded: ReadonlySet<string> | null;
  /** The draft switched format. Validator flights then replace stored ones. */
  modeChanged: boolean;
  /** The form has its own flight picker for this format (see `formOwnsFlight`). */
  formOwnsFlight: boolean;
  /**
   * #3105: the save moves the round to another course. A player's own tee
   * belongs to the old course, so every stored one goes back to the round's
   * tee — a row the form did not send too. A tee the form sends stands: the
   * form already reset its picks to the new course.
   */
  courseChanged?: boolean;
  actorUserId: string;
  guestIds: ReadonlySet<string>;
  nowIso: string;
};

/**
 * Ids the plan will insert: wanted by the form, not on the roster, and not
 * part of the roster the form was opened with. A player who left while the
 * form was open is in `loaded` and stays out. The action uses this to look up
 * guests before planning.
 */
export function plannedInsertIds(
  prior: readonly PriorRosterRow[],
  desired: readonly DesiredRosterRow[],
  loaded: ReadonlySet<string> | null,
): string[] {
  const priorIds = new Set(prior.map((r) => r.user_id));
  return desired
    .map((r) => r.user_id)
    .filter((id) => !priorIds.has(id) && !loaded?.has(id));
}

export function planRosterEdit(input: RosterEditInput): RosterEditPlan {
  const { prior, desired, loaded } = input;
  const priorById = new Map(prior.map((r) => [r.user_id, r]));
  const desiredIds = new Set(desired.map((r) => r.user_id));

  // With `loaded`, only players the organiser actually removed are deleted —
  // someone who signed up after the form opened is not in `loaded` and stays.
  // Without it (old tab) there is no way to tell, and we fall back to the
  // previous behaviour: the form's list is the roster.
  const deletes = loaded
    ? [...loaded].filter((id) => !desiredIds.has(id) && priorById.has(id))
    : prior.map((r) => r.user_id).filter((id) => !desiredIds.has(id));

  const insertIds = new Set(plannedInsertIds(prior, desired, loaded));
  const inserts: RosterInsertRow[] = desired
    .filter((r) => insertIds.has(r.user_id))
    .map((r) => ({
      user_id: r.user_id,
      team_number: r.team_number,
      flight_number: r.flight_number,
      tee_gender: r.tee_gender ?? 'mens',
      tee_box_id: r.tee_box_id ?? null,
      course_handicap: null,
      // #463: the organiser's own row is confirmed; others are pending. #1009:
      // a guest can never confirm themselves, so their row is confirmed here.
      accepted_at: input.guestIds.has(r.user_id)
        ? input.nowIso
        : acceptedAtForActor(input.actorUserId, r.user_id, input.nowIso),
    }));

  const updates: RosterEditPlan['updates'] = [];
  for (const want of desired) {
    const have = priorById.get(want.user_id);
    if (!have) continue;
    const patch: RosterPatch = {};
    const teamChanged = want.team_number !== have.team_number;
    if (teamChanged) patch.team_number = want.team_number;
    // The form owns the flight only for best ball (its flight picker). In
    // every other format the validator sets flight = team or null, while the
    // Flights section and the cup draw are what really set it — so a stored
    // flight stands unless the team moved or the draft changed format.
    const takeFlight =
      teamChanged ||
      input.modeChanged ||
      (input.formOwnsFlight && want.team_number !== null);
    if (takeFlight && want.flight_number !== have.flight_number) {
      patch.flight_number = want.flight_number;
    }
    if (want.tee_gender !== null && want.tee_gender !== have.tee_gender) {
      patch.tee_gender = want.tee_gender;
    }
    const wantTee = want.tee_box_id === undefined && input.courseChanged ? null : want.tee_box_id;
    if (wantTee !== undefined && wantTee !== (have.tee_box_id ?? null)) {
      patch.tee_box_id = wantTee;
    }
    if (Object.keys(patch).length > 0) {
      updates.push({ user_id: want.user_id, patch });
    }
  }

  // #3105: a row the form did not send (a late sign-up) keeps no tee from the
  // old course either.
  if (input.courseChanged) {
    const handled = new Set([...desiredIds, ...deletes]);
    for (const have of prior) {
      if (handled.has(have.user_id) || (have.tee_box_id ?? null) === null) continue;
      updates.push({ user_id: have.user_id, patch: { tee_box_id: null } });
    }
  }

  return { updates, inserts, deletes };
}

/**
 * The patches that take `patch` back: the same columns, as they stood in `prior`.
 * The seat and the tee go apart, so one that the database refuses (0266 for the
 * tee) does not keep the other from going back (#3199).
 */
export function undoRosterPatches(patch: RosterPatch, prior: PriorRosterRow): RosterPatch[] {
  const seat: RosterPatch = {};
  if ('team_number' in patch) seat.team_number = prior.team_number;
  if ('flight_number' in patch) seat.flight_number = prior.flight_number;
  const tee: RosterPatch = {};
  if ('tee_gender' in patch) tee.tee_gender = prior.tee_gender;
  if ('tee_box_id' in patch) tee.tee_box_id = prior.tee_box_id ?? null;
  return [seat, tee].filter((back) => Object.keys(back).length > 0);
}

/**
 * The `roster_loaded_ids` value for the roster an edit form was opened with.
 * Forms capture it ONCE, at mount (`useState` initialiser): the form keeps its
 * player selection across a save that bounces back to the same page
 * (`?error=…`), while the page re-renders with the server's newer roster. A
 * value rebuilt from those newer props would list a late sign-up the form
 * never showed, and the next save would delete them.
 */
export function rosterLoadedIdsValue(
  players: readonly { user_id: string }[] | undefined,
): string {
  return (players ?? []).map((p) => p.user_id).join(',');
}

/**
 * Reads `roster_loaded_ids` (comma-separated). Missing → `null`: a tab opened
 * before #2210, or the create flow. Empty string → an empty roster.
 */
export function parseLoadedRoster(formData: FormData): Set<string> | null {
  const raw = formData.get('roster_loaded_ids');
  if (raw === null) return null;
  return new Set(
    String(raw)
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id !== ''),
  );
}

/**
 * True only for best ball — the one format whose form has a flight picker
 * (`TeamsAssignmentSection`), pre-filled from the DB. Par-stableford also
 * reads `player_${i}_flight`, but the client always sends the team there.
 */
export function formOwnsFlight(mode: string): boolean {
  return mode === 'best_ball';
}

/**
 * True when the plan changes who plays whom: an insert, a delete, or a new
 * team. A flight, tee-category or tee patch alone does not.
 */
export function touchesCupRoster(plan: RosterEditPlan): boolean {
  return (
    plan.inserts.length > 0 ||
    plan.deletes.length > 0 ||
    plan.updates.some((u) => 'team_number' in u.patch)
  );
}

/**
 * #2482 (U12, F5): the seats a roster plan gives back before a new cap is
 * checked — one for each active player outside a team it removes. A team
 * keeps its full size while it has members (`registration_seats_held`), so a
 * removed teammate frees nothing here. Where everyone plays alone
 * (`seatTeamSize` 1, `registrationSeatTeamSize`) `team_number` is a seat or a
 * side, so every player removed gives one back.
 */
export function seatsFreedByPlan(
  prior: readonly { user_id: string; team_number: number | null; withdrawn_at: string | null }[],
  deletes: readonly string[],
  seatTeamSize: number,
): number {
  const removing = new Set(deletes);
  return prior.filter(
    (r) =>
      removing.has(r.user_id) &&
      r.withdrawn_at == null &&
      (r.team_number == null || seatTeamSize === 1),
  ).length;
}

/**
 * #3199: the seats a roster plan takes, by the same count: one for each player
 * outside a team or where everyone plays alone, the full size for a team that
 * is new, nothing for a player who joins a team that already holds its seats.
 */
export function seatsAddedByPlan(
  prior: readonly { team_number: number | null; withdrawn_at: string | null }[],
  inserts: readonly { team_number: number | null }[],
  seatTeamSize: number,
): number {
  if (seatTeamSize === 1) return inserts.length;
  const held = new Set(prior.filter((r) => r.withdrawn_at == null).map((r) => r.team_number));
  const teams = inserts.map((r) => r.team_number).filter((team) => team != null);
  const newTeams = new Set(teams.filter((team) => !held.has(team)));
  return inserts.length - teams.length + newTeams.size * seatTeamSize;
}
