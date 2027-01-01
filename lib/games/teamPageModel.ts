import type {
  AppTeamPageMember,
  AppTeamPagePerson,
  TeamRequestStatus,
} from '@/lib/games/appRoundInviteView';

/**
 * The team page's rules without words (#2840 del 5), for the web's
 * `/signup/[shortId]/team`. Pure (Type A).
 *
 * The drawing v3.1, «3. Lagsiden», is the spec. The rules have one home here:
 * the app's `native/app/src/lib/teamPageModel.ts` re-exports them and wraps
 * the two that take the whole team:
 *  - A free seat is a seat no row holds. A teammate who said no holds no seat
 *    in `addTeamMemberCore`, but keeps a row with «Bytt med en venn», so the
 *    free seats are `teamSize − 1 − rows`. #3192: a teammate somebody else
 *    turned down has no swap and holds no seat (`turnedDown`), so that row is
 *    left out of the count.
 *  - «2 av 3 har svart ja»: of those on the team now (the captain and everyone
 *    who has not said no), how many said yes. The captain counts as a yes.
 *    #3192: one who said yes and is not in the round (`notInRound`) is no yes,
 *    but holds the seat until the captain removes the row. After the start no
 *    seat can be filled, and the row counts no more.
 *  - «•••» is for a teammate who said yes or has not answered: «Send på nytt»
 *    only before an answer, «Gi kapteinsrollen» only for one who said yes and
 *    has a seat in the round, never for a guest (0228), «Fjern fra laget» for
 *    both. Someone the organiser gave a seat on the team has none (`seatOnly`):
 *    the captain has no request to change.
 *  - #3192: a team whose captain's request is closed is not signed up: no free
 *    seats and nothing to change (`isTeamClosed`).
 */

export type MemberState = 'approved' | 'pending' | 'declined';

/** `rejected` and `withdrawn` are both closed; `closedBy` says who answered. */
export function memberState(status: TeamRequestStatus): MemberState {
  if (status === 'approved') return 'approved';
  if (status === 'pending') return 'pending';
  return 'declined';
}

const RANK: Record<MemberState, number> = { approved: 0, pending: 1, declined: 2 };

/** Yes first, then waiting, then no; otherwise as the server sent them. */
export function orderedMembers<M extends Pick<AppTeamPageMember, 'status'>>(
  members: readonly M[],
): M[] {
  return members
    .map((member, index) => ({ member, index }))
    .sort(
      (a, b) =>
        RANK[memberState(a.member.status)] - RANK[memberState(b.member.status)] ||
        a.index - b.index,
    )
    .map(({ member }) => member);
}

/** Seats no row holds. 0 when the format has no team size. */
export function freeSlotCount(teamSize: number | null, memberRows: number): number {
  if (teamSize === null) return 0;
  return Math.max(0, teamSize - 1 - memberRows);
}

/**
 * A swap needs a seat too, counted as the server does (`addTeamMemberCore`): the
 * rows that are not a no. Always true when the format has no team size.
 */
export function hasSeatForSwap(
  teamSize: number | null,
  members: readonly Pick<AppTeamPageMember, 'status'>[],
): boolean {
  return (
    teamSize === null || members.filter((m) => memberState(m.status) !== 'declined').length < teamSize - 1
  );
}

/**
 * «2 av 3 har svart ja»: of those on the team now, how many said yes. `started`:
 * a row outside the round holds no seat any more, so only those still on the
 * team count (#3192).
 */
export function answeredYes(
  captain: Pick<AppTeamPagePerson, 'status' | 'notInRound' | 'hasSeat'> | null,
  members: readonly Pick<AppTeamPageMember, 'status' | 'notInRound' | 'onOtherTeam'>[],
  started: boolean,
): { yes: number; of: number } {
  const captainIn =
    captain !== null && !isTeamOut(captain) && !captain.notInRound ? 1 : 0;
  const active = members.filter(
    (m) => memberState(m.status) !== 'declined' && !m.onOtherTeam && !(started && m.notInRound),
  );
  return {
    yes: captainIn + active.filter((m) => m.status === 'approved' && !m.notInRound).length,
    of: captainIn + active.length,
  };
}

/** The captain's request is closed: nothing can be changed. `captain` is null when the row is unknown. */
export function isTeamClosed(captain: { status: TeamRequestStatus } | null): boolean {
  return captain !== null && memberState(captain.status) === 'declined';
}

/**
 * #3192: the team is not signed up: the captain's request is closed, and the
 * organiser has not added them to the round again (`hasSeat`).
 */
export function isTeamOut(captain: Pick<AppTeamPagePerson, 'status' | 'hasSeat'> | null): boolean {
  return isTeamClosed(captain) && !captain?.hasSeat;
}

/**
 * #3192: the captain withdrew the team: no captain any more, and pale. One the
 * organiser turned down is still the captain of a team that is not signed up.
 */
export function hasWithdrawnTeam(captain: Pick<AppTeamPagePerson, 'status' | 'closedBy' | 'hasSeat'>): boolean {
  return isTeamOut(captain) && captain.closedBy === 'self';
}

/** #3192: said yes, but the roster does not have them on this team. */
export function isOffTheTeam(member: Pick<AppTeamPageMember, 'notInRound' | 'onOtherTeam'>): boolean {
  return member.notInRound === true || member.onOtherTeam === true;
}

/**
 * #3192: who «På laget» is true for in «Velg en venn»: the captain, and the
 * teammates who said yes or have not answered. One who said no, or plays on
 * another team, is not on this one.
 */
export function onTeamUserIds(
  captain: Pick<AppTeamPagePerson, 'userId'> | null,
  members: readonly Pick<AppTeamPageMember, 'userId' | 'status' | 'onOtherTeam'>[],
): string[] {
  return [
    ...(captain ? [captain] : []),
    ...members.filter((m) => memberState(m.status) !== 'declined' && !m.onOtherTeam),
  ].map((p) => p.userId);
}

export type OwnAnswer = 'in' | 'waiting' | 'self' | 'team' | 'organiser' | 'none' | 'elsewhere';

/**
 * #3192: where a teammate stands, for the line under the team name. `in` and
 * `waiting` are on the team; only they read who may change it. A closed request
 * says who answered: `self` (their own no), `team` (the organiser turned down
 * the whole team) or `organiser` (only them). `none` is not in the round, and a
 * seat in the round on another team comes first: `elsewhere`.
 */
export function ownAnswer(team: {
  myRowId: string;
  myStatus: TeamRequestStatus;
  captain: Pick<AppTeamPagePerson, 'status' | 'closedBy'> | null;
  members: readonly Pick<
    AppTeamPageMember,
    'requestId' | 'closedBy' | 'hasSeat' | 'notInRound' | 'onOtherTeam'
  >[];
}): OwnAnswer {
  const me = team.members.find((m) => m.requestId === team.myRowId);
  const state = memberState(team.myStatus);
  if (state !== 'declined') {
    if (me?.onOtherTeam) return 'elsewhere';
    if (me?.notInRound) return 'none';
    return state === 'approved' ? 'in' : 'waiting';
  }
  if (me?.hasSeat) return 'elsewhere';
  const own = me?.closedBy;
  if (own !== 'organiser') return own ?? 'none';
  return team.captain?.closedBy === 'organiser' ? 'team' : 'organiser';
}

export type TeamNote = 'mustBeAdded' | 'captain' | 'member';

/**
 * #3192: the box at the bottom of the team page, `null` when no sentence is
 * true. Someone who said yes and is taken out of the round is told that the
 * organiser adds them, also with signups closed; in a cup the players are set
 * there. The captain, and a teammate on the team, read who may change it, as
 * long as somebody can: signups are open and the captain is in the round. After
 * the start, and with signups closed, the page has its own text.
 */
export function teamNote(team: {
  kind: 'captain' | 'member';
  myRowId: string;
  myStatus: TeamRequestStatus;
  captain: Pick<AppTeamPagePerson, 'status' | 'closedBy' | 'notInRound'> | null;
  members: Parameters<typeof ownAnswer>[0]['members'];
  started: boolean;
  signupsClosed: boolean;
  inCup: boolean;
}): TeamNote | null {
  if (team.started) return null;
  const captainOut = team.captain?.notInRound === true;
  const own = ownAnswer(team);
  const takenOut =
    team.kind === 'captain' ? captainOut : own === 'none' && memberState(team.myStatus) !== 'declined';
  if (takenOut) return team.inCup ? null : 'mustBeAdded';
  if (team.signupsClosed || captainOut || isTeamClosed(team.captain)) return null;
  if (team.kind === 'captain') return 'captain';
  return own === 'in' || own === 'waiting' ? 'member' : null;
}

export type MenuAction = 'resend' | 'transfer' | 'remove';

/**
 * What «•••» holds for this teammate. Empty: no «•••». `captainOut`: the captain
 * is not in the round, and removes nobody (#3192).
 */
export function menuActions(
  member: Pick<AppTeamPageMember, 'status' | 'isGuest' | 'seatOnly' | 'hasSeat'>,
  captainOut: boolean,
): MenuAction[] {
  if (captainOut) return menuActions(member, false).filter((action) => action !== 'remove');
  if (member.seatOnly) return [];
  switch (memberState(member.status)) {
    case 'pending':
      return ['resend', 'remove'];
    case 'approved':
      return member.isGuest || !member.hasSeat ? ['remove'] : ['transfer', 'remove'];
    case 'declined':
      return [];
  }
}

/**
 * You have a team page in the round (#2840): you are the captain, or a teammate
 * who has not said no. The web's signup page links to it («Gå til laget»), and
 * the app's «Se laget» reads the same rule (`hasTeamPage` in the round view).
 */
export function hasTeamPage(
  row: { status: TeamRequestStatus; is_team_captain: boolean; team_request_id: string | null } | null,
): boolean {
  if (!row || (row.status !== 'pending' && row.status !== 'approved')) return false;
  return row.is_team_captain || row.team_request_id != null;
}
