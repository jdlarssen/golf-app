import type { AppLocale } from '@/i18n/routing';
import { finishedResultBadge } from '@/lib/games/finishedResultBadge';
import {
  formatRelativeDayLocale,
  formatShortDayMonthLocale,
  formatTeeOffClockLocale,
  intlLocaleTag,
} from '@/lib/i18n/format';
import { osloParts } from '@/lib/format/teeOff';
import { OSLO_ZONE, zoneParts } from '@/lib/format/zoneTime';
import type { ResultSummary } from '@/lib/scoring/resultSummary';
import {
  buildNotificationText,
  gameCancelledLine,
  type NotificationTranslator,
} from './cardContent';
import { notificationDestination } from './deeplink';
import { inboxPerson, type InboxPerson } from './inboxPerson';
import { NOTIFICATION_ICON, type NotificationIconName } from './icons';
import { isKnownKind } from './readOnVisit';
import type { NotificationKind, NotificationPayload } from './types';

/**
 * The inbox as a board (#2263): one home for which notification needs action,
 * which ones group together, which section a row lands in, and what it says.
 *
 * Pure: no React, no Supabase. The web inbox (`app/[locale]/innboks`) renders
 * from it, and so does the server route the app reads (`app/api/inbox`).
 *
 * Sections: KREVER HANDLING holds unread rows that ask you to do something;
 * the rest go under I DAG or TIDLIGERE by Oslo calendar day. Delivered cards
 * and open-signup heads-ups group per game, and read approval requests group
 * the same way, so twelve cards from one round are one row.
 *
 * #2759: such a row stands until the matter is done (`isWaitingRow`), so a tap
 * only opens it. `findSettledActionIds` is the one that takes it out.
 */

/** A `notifications` row as the inbox reads it. */
export type InboxRow = {
  id: string;
  kind: NotificationKind;
  payload: NotificationPayload;
  read_at: string | null;
  created_at: string;
};

export type InboxFilter = 'all' | 'action' | 'friends';
export type InboxSectionKey = 'action' | 'today' | 'earlier';

/** The button(s) a row in KREVER HANDLING gets — keys under `inbox.buttons`. */
export type ActionKey =
  | 'review'
  | 'decide'
  | 'deliver'
  | 'enterScore'
  | 'fixCard'
  | 'reply'
  | 'inviteNew'
  | 'confirm'
  | 'seeMissing'
  | 'seePayment'
  | 'finishGame'
  | 'playRound';

export const GROUPABLE_KINDS = [
  'peer_approval_request',
  'scorecard_submitted',
  'registration_request',
] as const;
export type GroupableKind = (typeof GROUPABLE_KINDS)[number];

/**
 * A row on the board. `single.rows` holds every notification the row stands
 * for — usually just `row`, but a group that turned out to be one person (two
 * deliveries from Marte) is shown as her single row and still marks both read.
 */
export type InboxEntry =
  | { type: 'single'; key: string; row: InboxRow; rows: InboxRow[]; unread: boolean }
  | {
      type: 'group';
      key: string;
      kind: GroupableKind;
      gameId: string;
      rows: InboxRow[];
      newest: InboxRow;
      unread: boolean;
    };

export type InboxSections = Record<InboxSectionKey, InboxEntry[]>;

// #2800: a friend's brag too. One to a league player sits here as well: the
// chip is chosen by kind alone, and there is no league chip.
export const FRIEND_KINDS: ReadonlySet<NotificationKind> = new Set([
  'friend_request',
  'friend_accepted',
  'friend_achievement',
]);

/**
 * Which button a row gets in KREVER HANDLING, or `null` when the row only
 * tells you something. Exhaustive over `NotificationKind`: a new kind does not
 * compile until it is placed here.
 *
 * `registration_request` asks for an answer when it is a pending request
 * (`request_id`). The varsel only goes to the game's organiser, and the
 * server decides who may answer (`registrationDecisionCore`, #2440), so the
 * inbox carries no role.
 */
export function inboxActionKey(row: Pick<InboxRow, 'kind' | 'payload'>): ActionKey | null {
  switch (row.kind) {
    case 'peer_approval_request':
    case 'league_marker_request':
      return 'review';
    case 'registration_request': {
      const p = row.payload as NotificationPayload<'registration_request'>;
      return p.request_id ? 'decide' : null;
    }
    // #3104 B6: «Godkjenn» / «Avvis». Only admins get it, and the RPCs refuse
    // anyone else (`decideCourseProposal`).
    case 'course_change_proposed':
      return 'decide';
    case 'deliver_reminder':
      return 'deliver';
    case 'missing_score_reminder':
      return 'enterScore';
    case 'scorecard_rejected':
    case 'scorecard_reopened':
      return 'fixCard';
    case 'friend_request':
    case 'team_invite':
    case 'club_join_request':
      return 'reply';
    case 'team_member_withdrew':
      return 'inviteNew';
    case 'player_added':
    case 'invite':
      return 'confirm';
    case 'auto_start_blocked':
      return 'seeMissing';
    case 'payment_reminder':
      return 'seePayment';
    case 'all_scorecards_delivered':
    case 'game_stale_reminder':
      return 'finishGame';
    case 'league_round_open':
    case 'league_round_closing':
      return 'playRound';
    case 'scorecard_submitted':
    case 'scorecard_approved':
    case 'game_finished':
    case 'game_reopened':
    case 'product_update':
    case 'registration_approved':
    case 'registration_rejected':
    case 'registration_expired':
    case 'cup_finished':
    case 'cup_started':
    case 'cup_signup':
    case 'cup_lineup_revealed':
    case 'club_role_changed':
    case 'friend_accepted':
    case 'game_started':
    case 'game_moved':
    case 'tee_time_changed':
    case 'achievement_unlocked':
    case 'idea_built':
    case 'game_cancelled':
    case 'friend_achievement':
    case 'rare_shot_shared':
    // #2483: a status; the page it opens is where the reminders are.
    case 'organizer_evening_status':
    // #2450: a reminder of the round tomorrow, nothing to answer.
    case 'player_evening_reminder':
    // #3044: a question the player may answer, never something that waits.
    case 'league_survey':
    // #3043: news, nothing to answer.
    case 'kavalkade_open':
    // #3104: the admin's answer to the player's proposal.
    case 'course_change_decided':
      return null;
    default: {
      const unhandled: never = row.kind;
      return unhandled;
    }
  }
}

/** `${kind}:${game_id}` for rows that group per game, else `null`. */
export function inboxGroupKey(row: Pick<InboxRow, 'kind' | 'payload'>): string | null {
  switch (row.kind) {
    case 'peer_approval_request':
    case 'scorecard_submitted':
      return `${row.kind}:${(row.payload as { game_id: string }).game_id}`;
    case 'registration_request': {
      const p = row.payload as NotificationPayload<'registration_request'>;
      // A pending request is answered one by one, so it never groups.
      return p.request_id ? null : `${row.kind}:${p.game_id}`;
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

// `inboxPerson` lives in its own module so the app can share it (#3097).
export { inboxPerson, type InboxPerson } from './inboxPerson';

/** The payload field that names the person a row is about, per kind. */
const PERSON_FIELD: Partial<Record<NotificationKind, string>> = {
  invite: 'invited_by_name',
  team_invite: 'invited_by_name',
  peer_approval_request: 'submitter_name',
  scorecard_submitted: 'player_name',
  scorecard_approved: 'approver_name',
  scorecard_rejected: 'rejecter_name',
  scorecard_reopened: 'actor_name',
  game_reopened: 'actor_name',
  friend_request: 'actor_name',
  friend_accepted: 'actor_name',
  registration_request: 'requester_name',
  club_join_request: 'requester_name',
  team_member_withdrew: 'withdrawn_player_name',
  cup_signup: 'participant_name',
  player_added: 'added_by_name',
  game_moved: 'moved_by_name',
  friend_achievement: 'player_name',
  course_change_proposed: 'requester_name',
  rare_shot_shared: 'player_name',
};

/** The raw name of the person a row is about, or `null`. */
export function rowPersonName(row: Pick<InboxRow, 'kind' | 'payload'>): string | null {
  const field = PERSON_FIELD[row.kind];
  if (!field) return null;
  const value = (row.payload as Record<string, unknown>)[field];
  return typeof value === 'string' && value.trim() ? value : null;
}

/** The card owner's id on delivered-card rows (#2263), when the row has it. */
function rowPersonId(row: InboxRow): string | null {
  const p = row.payload as { submitter_id?: string; player_id?: string };
  if (row.kind === 'peer_approval_request') return p.submitter_id ?? null;
  if (row.kind === 'scorecard_submitted') return p.player_id ?? null;
  return null;
}

export type GroupPeople = { named: InboxPerson[]; total: number };

/**
 * The distinct people behind a group, newest first. Deduplicated by the card
 * owner's id when the row has it, else by name; a row without either counts as
 * its own person (shown only in «+N»). A row from before the id existed is
 * matched to a row with the id through the name, so the same card delivered
 * before and after the deploy is one person — unless that name belongs to more
 * than one id, where the name cannot tell them apart.
 */
export function groupPeople(rows: InboxRow[]): GroupPeople {
  const idByName = new Map<string, string | null>();
  for (const row of rows) {
    const id = rowPersonId(row);
    const person = inboxPerson(rowPersonName(row));
    if (!id || !person) continue;
    const name = person.full.toLowerCase();
    const known = idByName.get(name);
    idByName.set(name, known === undefined || known === id ? id : null);
  }

  const seen = new Set<string>();
  const named: InboxPerson[] = [];
  let total = 0;
  for (const row of rows) {
    const person = inboxPerson(rowPersonName(row));
    const id = rowPersonId(row) ?? (person ? idByName.get(person.full.toLowerCase()) : null);
    const key = id ? `id:${id}` : person ? `name:${person.full.toLowerCase()}` : `row:${row.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    total += 1;
    if (person) named.push(person);
  }
  return { named, total };
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

/** Days since the epoch for the Oslo calendar date of an ISO instant. */
function osloDay(ms: number): number {
  const p = osloParts(new Date(ms));
  return Math.round(Date.UTC(p.year, p.month, p.day) / 86_400_000);
}

/** Same Oslo calendar day? Oslo-pinned (#648) so server and browser agree. */
export function isSameYmd(a: string | number, b: string | number): boolean {
  return osloDay(new Date(a).getTime()) === osloDay(new Date(b).getTime());
}

function newestFirst(rows: InboxRow[]): InboxRow[] {
  return [...rows].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

/**
 * Turns rows (newest first) into entries. A group stands where its newest
 * member stands. In KREVER HANDLING only approval requests group, and always
 * as a group (the row counts the cards); elsewhere a group of one person is a
 * plain row.
 */
function toEntries(rows: InboxRow[], mode: 'action' | 'rest'): InboxEntry[] {
  const order: (InboxEntry | { pending: string })[] = [];
  const members = new Map<string, InboxRow[]>();
  for (const row of rows) {
    const key =
      mode === 'action'
        ? row.kind === 'peer_approval_request'
          ? inboxGroupKey(row)
          : null
        : inboxGroupKey(row);
    if (!key) {
      order.push({ type: 'single', key: row.id, row, rows: [row], unread: row.read_at == null });
      continue;
    }
    const list = members.get(key);
    if (list) list.push(row);
    else {
      members.set(key, [row]);
      order.push({ pending: key });
    }
  }
  return order.map((item) => {
    if (!('pending' in item)) return item;
    const list = members.get(item.pending)!;
    const newest = list[0]!;
    const unread = list.some((r) => r.read_at == null);
    if (mode === 'rest' && groupPeople(list).total <= 1) {
      return { type: 'single', key: newest.id, row: newest, rows: list, unread };
    }
    return {
      type: 'group',
      key: item.pending,
      kind: newest.kind as GroupableKind,
      gameId: (newest.payload as { game_id: string }).game_id,
      rows: list,
      newest,
      unread,
    };
  });
}

/**
 * The board. `action` = unread rows with an action key; the rest split on the
 * Oslo calendar day of `created_at`. `friends` keeps friend requests and new
 * friendships in every section; `action` shows only KREVER HANDLING.
 *
 * #2480: a row of a kind this code does not know is left off (`isKnownKind`):
 * it has no text here, and one such row took the whole inbox down. Every
 * section and the «Krever handling» count go through here.
 */
export function buildInboxSections(
  rows: InboxRow[],
  opts: { filter: InboxFilter; now: number },
): InboxSections {
  const sorted = newestFirst(rows.filter((r) => isKnownKind(r.kind)));
  const visible =
    opts.filter === 'friends' ? sorted.filter((r) => FRIEND_KINDS.has(r.kind)) : sorted;
  const actionRows = visible.filter(
    (r) => r.read_at == null && inboxActionKey(r) !== null,
  );
  const action = toEntries(actionRows, 'action');
  if (opts.filter === 'action') return { action, today: [], earlier: [] };

  const inAction = new Set(actionRows.map((r) => r.id));
  const rest = visible.filter((r) => !inAction.has(r.id));
  return {
    action,
    today: toEntries(rest.filter((r) => isSameYmd(r.created_at, opts.now)), 'rest'),
    earlier: toEntries(rest.filter((r) => !isSameYmd(r.created_at, opts.now)), 'rest'),
  };
}

/** The number on the «Krever handling» chip: rows in the section, a group counting once. */
export function countActionRows(rows: InboxRow[]): number {
  return buildInboxSections(rows, { filter: 'all', now: 0 }).action.length;
}

/**
 * When a read hit its row limit, drop the rows from its oldest Oslo day, so no
 * group is shown cut short (a round's twelve cards as «7 scorekort levert").
 * Keeps everything if that would leave nothing.
 */
export function trimToWholeDays<T extends Pick<InboxRow, 'created_at'>>(
  rows: T[],
  limit: number,
): T[] {
  if (rows.length < limit || rows.length === 0) return rows;
  const oldest = rows.reduce((min, r) =>
    new Date(r.created_at).getTime() < new Date(min.created_at).getTime() ? r : min,
  );
  const kept = rows.filter((r) => !isSameYmd(r.created_at, oldest.created_at));
  return kept.length > 0 ? kept : rows;
}

// ---------------------------------------------------------------------------
// Rows that no longer wait
// ---------------------------------------------------------------------------

/** A card the settle rules read: `game_players` in the games of the viewer's rows. */
export type SettledCard = {
  game_id: string;
  user_id: string;
  submitted_at: string | null;
  approved_at: string | null;
  withdrawn_at: string | null;
  marker_user_id: string | null;
};

/** The viewer's own `game_players` row. */
export type SettledOwnPlayer = {
  paid_at: string | null;
  submitted_at: string | null;
  accepted_at: string | null;
  withdrawn_at: string | null;
};

export type SettledInputs = {
  viewerId: string;
  /** The request's clock. A league round whose deadline has passed has nothing left to play (#2638). */
  now: number;
  /** `game_registration_requests.status` per request id; a missing id is gone. */
  requestStatus: ReadonlyMap<string, string>;
  /** `course_change_proposals.status` per proposal id (#3104); a missing id is gone. */
  proposalStatus: ReadonlyMap<string, string>;
  /** Every card in the games the rows need cards from (`loadInboxBoard`). */
  cards: ReadonlyArray<SettledCard>;
  /** The viewer's own player row per game; a missing id means not on the roster. */
  own: ReadonlyMap<string, SettledOwnPlayer>;
  /** `games.status` per game; a missing id means the game is gone. */
  gameStatus: ReadonlyMap<string, string>;
  /** The status of the viewer's own request per game, for team invites; a missing id was removed. */
  ownRequestStatus: ReadonlyMap<string, string>;
  /**
   * #3192: when the viewer's own request was made, for the games where it is a
   * captain's. A team of their own is newer than an invitation to another. One
   * who took over the captaincy kept the request the invitation was about.
   */
  captainSince: ReadonlyMap<string, string>;
  /** Who still has a friend request waiting for the viewer. */
  pendingFriendIds: ReadonlySet<string>;
  /** Clubs where someone waits and the viewer is still owner or admin. */
  pendingClubIds: ReadonlySet<string>;
  /** League rounds where the viewer is in a flight, played or in progress (`roundPlayerLocks`). */
  playedRoundIds: ReadonlySet<string>;
};

/** #2638: the id of the newest `league_round_closing` per round, read or not. */
function newestClosingReminderByRound(rows: InboxRow[]): Map<string, string> {
  return newestByKey(rows, (row) =>
    row.kind === 'league_round_closing'
      ? (row.payload as NotificationPayload<'league_round_closing'>).round_id
      : null,
  );
}

function newestByKey(rows: InboxRow[], keyOf: (row: InboxRow) => string | null): Map<string, string> {
  const newest = new Map<string, InboxRow>();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === null) continue;
    const seen = newest.get(key);
    if (!seen || Date.parse(row.created_at) > Date.parse(seen.created_at)) newest.set(key, row);
  }
  return new Map([...newest].map(([key, row]) => [key, row.id]));
}

/**
 * Whose card a «sent back» row is about, as a key, or `null` for the
 * deliverer's copy from before #2759, which does not say. #2200: the copy to the
 * one who delivered the card for someone else carries the owner's id.
 */
function sendBackKey(row: InboxRow): string | null {
  if (row.kind !== 'scorecard_rejected' && row.kind !== 'scorecard_reopened') return null;
  const p = row.payload as { game_id: string; player_name?: string | null; player_id?: string };
  if (p.player_id) return `${p.game_id}:${p.player_id}`;
  return p.player_name ? null : `${p.game_id}:own`;
}

/**
 * Unread rows whose matter is done (#2263, #2759, the owner's answers
 * 2026-11-04). This is the only way a row that waits gets read, on the web and
 * in the app: a tap, a visit or «Marker alt lest» leaves it alone
 * (`isWaitingRow`). So a rule here must see every way the matter can end, or
 * the row stays lit with nothing left to do.
 *
 * In short:
 * - the game is over or gone, or the viewer has left it, ends what was asked of
 *   them there;
 * - cards to approve follow THAT card (#2200: its owner, never who delivered it);
 * - a card sent back follows THAT card too, and only the newest row per card
 *   waits;
 * - a confirmation waits on `accepted_at`. In an open game a team invite has no
 *   pending request, since the captain's request approves it right away
 *   («ikke bekreftet ennå»), so it waits on the seat like `invite`.
 */
export function findSettledActionIds(rows: InboxRow[], inputs: SettledInputs): string[] {
  const newestClosing = newestClosingReminderByRound(rows);
  const newestSendBack = newestByKey(rows, sendBackKey);
  const statusOf = (gameId: string) => inputs.gameStatus.get(gameId);
  const gameOver = (gameId: string) => {
    const status = statusOf(gameId);
    return status === undefined || status === 'finished';
  };
  const gameStarted = (gameId: string) => gameOver(gameId) || statusOf(gameId) === 'active';
  const viewerOut = (gameId: string) => {
    const me = inputs.own.get(gameId);
    return !me || me.withdrawn_at != null;
  };
  const cardOf = (gameId: string, userId: string) =>
    inputs.cards.find((c) => c.game_id === gameId && c.user_id === userId);

  const done = (row: InboxRow): boolean => {
    switch (row.kind) {
      case 'registration_request': {
        const p = row.payload as NotificationPayload<'registration_request'>;
        // Started: the signup page and «Godta» both refuse it (`game_locked`),
        // and the start's auto-reject is best-effort.
        return (
          p.request_id != null &&
          (inputs.requestStatus.get(p.request_id) !== 'pending' || gameStarted(p.game_id))
        );
      }
      // #3104: decided from the Sekretariat or by another admin. The decision
      // archives every admin's card, best effort; this catches the rest.
      case 'course_change_proposed': {
        const p = row.payload as NotificationPayload<'course_change_proposed'>;
        return inputs.proposalStatus.get(p.proposal_id) !== 'pending';
      }
      case 'peer_approval_request': {
        const p = row.payload as NotificationPayload<'peer_approval_request'>;
        if (gameOver(p.game_id) || viewerOut(p.game_id)) return true;
        if (p.submitter_id) {
          const card = cardOf(p.game_id, p.submitter_id);
          return !card || card.approved_at != null || card.submitted_at == null || card.withdrawn_at != null;
        }
        // Older rows: settled once nobody else has a card waiting.
        return !inputs.cards.some(
          (c) =>
            c.game_id === p.game_id &&
            c.user_id !== inputs.viewerId &&
            c.submitted_at != null &&
            c.approved_at == null &&
            c.withdrawn_at == null,
        );
      }
      // #2661: the same states as the marker's page (`markerReviewAccess`).
      case 'league_marker_request': {
        const p = row.payload as NotificationPayload<'league_marker_request'>;
        const card = cardOf(p.game_id, p.player_id);
        return (
          statusOf(p.game_id) !== 'active' ||
          !card ||
          card.approved_at != null ||
          card.submitted_at == null ||
          card.withdrawn_at != null ||
          card.marker_user_id !== inputs.viewerId
        );
      }
      case 'payment_reminder': {
        const p = row.payload as NotificationPayload<'payment_reminder'>;
        return gameOver(p.game_id) || viewerOut(p.game_id) || inputs.own.get(p.game_id)?.paid_at != null;
      }
      case 'deliver_reminder': {
        const p = row.payload as NotificationPayload<'deliver_reminder'>;
        if (gameOver(p.game_id)) return true;
        if (p.card_user_ids) {
          return p.card_user_ids.every((id) => {
            const card = cardOf(p.game_id, id);
            return !card || card.submitted_at != null || card.withdrawn_at != null;
          });
        }
        if (p.others_count) return false;
        return viewerOut(p.game_id) || inputs.own.get(p.game_id)?.submitted_at != null;
      }
      // #2268: a delivered card has every hole, so the nudge is done.
      case 'missing_score_reminder': {
        const p = row.payload as NotificationPayload<'missing_score_reminder'>;
        return gameOver(p.game_id) || viewerOut(p.game_id) || inputs.own.get(p.game_id)?.submitted_at != null;
      }
      case 'scorecard_rejected':
      case 'scorecard_reopened': {
        const p = row.payload as NotificationPayload<'scorecard_rejected'> & { player_id?: string };
        if (gameOver(p.game_id)) return true;
        const key = sendBackKey(row);
        if (key === null) return false;
        if (newestSendBack.get(key) !== row.id) return true;
        if (p.player_id) {
          const card = cardOf(p.game_id, p.player_id);
          return !card || card.submitted_at != null || card.withdrawn_at != null;
        }
        return viewerOut(p.game_id) || inputs.own.get(p.game_id)?.submitted_at != null;
      }
      // #463: opening the game (or the team page) confirms the seat.
      case 'invite':
      case 'player_added': {
        const p = row.payload as NotificationPayload<'invite'>;
        return gameOver(p.game_id) || viewerOut(p.game_id) || inputs.own.get(p.game_id)?.accepted_at != null;
      }
      case 'team_invite': {
        const p = row.payload as NotificationPayload<'team_invite'>;
        if (gameOver(p.game_id)) return true;
        // #3192: a team of their own is the answer to the invitation.
        const captainSince = inputs.captainSince.get(p.game_id);
        if (captainSince && Date.parse(captainSince) > Date.parse(row.created_at)) return true;
        const request = inputs.ownRequestStatus.get(p.game_id);
        if (request === 'pending') return gameStarted(p.game_id);
        if (request !== 'approved') return true;
        // Yes, and no seat: the captain has no team yet, so nothing to confirm.
        return viewerOut(p.game_id) || inputs.own.get(p.game_id)?.accepted_at != null;
      }
      // No data says the captain has invited someone new. A tap takes it out,
      // and once the round has started there is no one to invite.
      case 'team_member_withdrew': {
        const p = row.payload as NotificationPayload<'team_member_withdrew'>;
        return gameStarted(p.game_id);
      }
      // Blocked from starting: done when it no longer waits to start.
      case 'auto_start_blocked': {
        const p = row.payload as NotificationPayload<'auto_start_blocked'>;
        return statusOf(p.game_id) !== 'scheduled';
      }
      // #2203: both ask the organiser to finish the game; a finished game is done.
      case 'all_scorecards_delivered':
      case 'game_stale_reminder': {
        const p = row.payload as NotificationPayload<'all_scorecards_delivered'>;
        return gameOver(p.game_id);
      }
      case 'friend_request': {
        const p = row.payload as NotificationPayload<'friend_request'>;
        return !inputs.pendingFriendIds.has(p.actor_id);
      }
      // The row names nobody by id, so it stands while anyone waits in the club.
      case 'club_join_request': {
        const p = row.payload as NotificationPayload<'club_join_request'>;
        return !inputs.pendingClubIds.has(p.group_id);
      }
      // #2638: both ask the player to play the round; a closed round cannot be
      // played. An extended deadline sends a new reminder, and the older one
      // names a deadline that no longer holds. A flight the viewer withdrew
      // from does not count (`roundPlayerLocks`): they can start a new one.
      case 'league_round_open':
      case 'league_round_closing': {
        const p = row.payload as NotificationPayload<'league_round_open'>;
        return (
          Date.parse(p.closes_at) <= inputs.now ||
          inputs.playedRoundIds.has(p.round_id) ||
          (row.kind === 'league_round_closing' && newestClosing.get(p.round_id) !== row.id)
        );
      }
      default:
        return false;
    }
  };
  return rows.filter((row) => row.read_at == null && done(row)).map((row) => row.id);
}

/**
 * The inbox as the web page and the app's route both read it (#2759,
 * `loadInboxBoard`). No writes: the caller archives `staleIds` and marks
 * `settledIds` in `after()`.
 */
export type InboxBoard = {
  /** What the board shows. A settled row is read here already. */
  rows: InboxRow[];
  /** Signup rows about a game that is gone. Hidden; the caller archives them (#1393). */
  staleIds: string[];
  /** Unread rows whose matter is done. The caller marks them read (#2263). */
  settledIds: string[];
  teeOffByGame: Record<string, string | null>;
  /** #3099: `games.timezone` per game id, for the clock on a signup row. */
  timezoneByGame?: Record<string, string>;
  resultByGame: Record<string, ResultSummary | null>;
  finishedGameIds: string[];
  leagueFlightGameIds: string[];
  /** One «now» per request, so server and browser write the same relative times. */
  now: number;
};

// ---------------------------------------------------------------------------
// What a row says
// ---------------------------------------------------------------------------

export type InboxAvatar =
  | { kind: 'people'; initials: string[]; more: number }
  | { kind: 'place'; rank: number }
  | { kind: 'icon'; icon: NotificationIconName };

export type InboxEntryView = {
  title: string;
  subtitle: string;
  /** The subtitle is someone's own words (a rejection reason): clamp it. */
  subtitleIsFreeText: boolean;
  /** A signup greeting, already in quotes. */
  quote: string | null;
  /** `product_update` body text. */
  body: string | null;
  /** `product_update` call to action, when it has a link. */
  cta: { href: string; label: string } | null;
  avatar: InboxAvatar;
  /** «2. plass av 12» for screen readers when the disc shows a place. */
  placeLabel: string | null;
  destination: string | null;
  actionKey: ActionKey | null;
};

export type InboxTextContext = {
  /** `inbox` namespace. */
  t: NotificationTranslator;
  /** `finishedCard` namespace. */
  tFinished: NotificationTranslator;
  locale: AppLocale;
  now: number;
  /** `games.scheduled_tee_off_at` per game id (signup rows). */
  teeOffByGame: Readonly<Record<string, string | null>>;
  /** #3099: `games.timezone` per game id; a game without one reads as Oslo. */
  timezoneByGame?: Readonly<Record<string, string>>;
  /** Own `game_players.result_summary` per game id (result rows). */
  resultByGame: Readonly<Record<string, ResultSummary | null>>;
  /** Games whose status is `finished` — a reopened game shows no place. */
  finishedGameIds: readonly string[];
  /** #2712: league flights; they say «Godkjent», not a place. */
  leagueFlightGameIds?: readonly string[];
};

/** Kinds whose catalog detail says something the target page does not. */
const DETAIL_KINDS: ReadonlySet<NotificationKind> = new Set([
  'club_role_changed',
  'auto_start_blocked',
  'registration_expired',
  'registration_rejected',
  'payment_reminder',
  'achievement_unlocked',
  'scorecard_rejected',
  // #2203: the title already names the game, so the detail says why instead.
  // all_scorecards_delivered stays out: its title has no game name, and the
  // default subtitle gives it.
  'game_stale_reminder',
  // #2638: the title names the round and the league; the detail gives the
  // deadline (open) or says you have not played it (closing).
  'league_round_open',
  'league_round_closing',
  // #3044: the title asks; the detail gives the deadline, or says you have not
  // answered.
  'league_survey',
  // #2480: the title names the game; the detail gives the new tee-off.
  'game_moved',
  // #2451: the title says the start time moved; the detail names the game and
  // the new time.
  'tee_time_changed',
  // #2800: the title names who and what; the detail gives the holes and course.
  'friend_achievement',
  'rare_shot_shared',
  // #2483: the title names the game; the detail says who has confirmed.
  'organizer_evening_status',
  // #2450: the title names the game; the detail gives time, course, tee and flight.
  'player_evening_reminder',
  // #3043: «Kavalkaden er klar» does not say what is in it; the detail does.
  'kavalkade_open',
  // #3104: the title names who and which course; the detail says what changes
  // (proposed), or what the answer means (decided).
  'course_change_proposed',
  'course_change_decided',
]);

/**
 * Whether the row's subtitle is the catalog detail. #2482: a seat from the
 * waiting list says «Du fikk plass fra ventelista»; the title alone reads like
 * the organiser's «Godta», which keeps the game name.
 */
function showsDetail(row: InboxRow): boolean {
  return (
    DETAIL_KINDS.has(row.kind) ||
    (row.kind === 'registration_approved' &&
      (row.payload as { fromWaitlist?: boolean }).fromWaitlist === true) ||
    // #2451: «Lørdagsrunden · du går ut 09:10» when the round has several
    // start groups. Without a time the detail is the game name, as before.
    (row.kind === 'invite' && Boolean((row.payload as { tee_off_at?: string }).tee_off_at))
  );
}

/** Kinds whose detail carries a person's own words. */
const FREE_TEXT_KINDS: ReadonlySet<NotificationKind> = new Set([
  'registration_rejected',
  'scorecard_rejected',
]);

const SEP = ' · ';

function relTime(iso: string, ctx: InboxTextContext): string {
  return formatRelativeDayLocale(iso, ctx.locale, ctx.now);
}

function contextName(payload: NotificationPayload): string | null {
  const p = payload as { game_name?: string | null; tournament_name?: string; group_name?: string };
  return p.game_name ?? p.tournament_name ?? p.group_name ?? null;
}

/** The payload with the person's name cut to the first name (titles use first names). */
function withFirstName(row: InboxRow): NotificationPayload {
  const field = PERSON_FIELD[row.kind];
  const person = inboxPerson(rowPersonName(row));
  if (!field || !person) return row.payload;
  return { ...(row.payload as object), [field]: person.short } as NotificationPayload;
}

function catalogText(row: InboxRow, t: NotificationTranslator, locale?: AppLocale) {
  // #3099: the detail's tee-off strings need the reader's locale; a title-only caller can omit it.
  return buildNotificationText(row.kind, withFirstName(row), t, locale);
}

/**
 * Title for an action-kind row that is no longer waiting (read, or settled).
 * A catalog title that says something waits is put in the past; the others
 * already read as past and stay.
 */
function readTitle(row: InboxRow, t: NotificationTranslator): string {
  const short = inboxPerson(rowPersonName(row))?.short;
  switch (row.kind) {
    case 'deliver_reminder': {
      const p = row.payload as NotificationPayload<'deliver_reminder'>;
      return t(p.others_count ? 'readTitles.deliverReminderKept' : 'readTitles.deliverReminder');
    }
    case 'missing_score_reminder':
      return t('readTitles.missingScoreReminder');
    case 'scorecard_rejected':
      return t('readTitles.scorecardRejected');
    case 'friend_request':
      return t('readTitles.friendRequest', { actorName: short ?? t('someoneFallback') });
    case 'team_invite': {
      const p = row.payload as NotificationPayload<'team_invite'>;
      return t('readTitles.teamInvite', {
        invitedByName: short ?? t('somePlayerFallback'),
        teamName: p.team_name ?? t('someTeamFallback'),
      });
    }
    case 'club_join_request':
      return t('readTitles.clubJoinRequest', { requesterName: short ?? t('somePlayerFallback') });
    case 'payment_reminder':
      return t('readTitles.paymentReminder');
    // #2203: no game name here; the subtitle carries it (not a detail kind).
    case 'all_scorecards_delivered':
      return t('readTitles.allScorecardsDelivered');
    case 'game_stale_reminder': {
      const p = row.payload as NotificationPayload<'game_stale_reminder'>;
      return t('readTitles.gameStaleReminder', { gameName: p.game_name });
    }
    default:
      return catalogText(row, t).title;
  }
}

/** «Marte, Jonas og 2 til» — newest first, the whole list up to three named people. */
export function namesLine(people: GroupPeople, ctx: Pick<InboxTextContext, 't' | 'locale'>): string {
  const { t, locale } = ctx;
  if (people.named.length === 0) {
    return people.total <= 1 ? t('somePlayerFallback') : t('board.somePlayers', { count: people.total });
  }
  const names = people.named.map((p) => p.short);
  let parts: string[];
  if (names.length === people.total && people.total <= 3) {
    parts = names;
  } else {
    const shown = names.slice(0, 2);
    const rest = people.total - shown.length;
    parts = rest > 0 ? [...shown, t('board.moreNames', { count: rest })] : shown;
  }
  return new Intl.ListFormat(intlLocaleTag(locale), { type: 'conjunction' }).format(parts);
}

/** `d` itself for an Oslo round, else noon UTC on the day `d` falls on in `zone`. */
function onZoneDay(d: Date, zone: string | null | undefined): Date {
  if (!zone || zone === OSLO_ZONE) return d;
  const { year, month, day } = zoneParts(d, zone);
  return new Date(Date.UTC(year, month, day, 12));
}

/** «1. okt kl. 17:30» on the round's clock (#3099; Oslo when `zone` is absent), or `null` without a start time. */
export function teeOffLine(
  iso: string | null | undefined,
  ctx: Pick<InboxTextContext, 't' | 'locale'>,
  zone?: string | null,
): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return ctx.t('board.teeOff', {
    // The helper reads the Oslo day; noon UTC on the round's own calendar day is
    // that same day in Oslo all year.
    date: formatShortDayMonthLocale(onZoneDay(d, zone), ctx.locale),
    time: formatTeeOffClockLocale(d, ctx.locale, zone),
  });
}

function peopleAvatar(people: GroupPeople, fallback: NotificationKind): InboxAvatar {
  if (people.named.length === 0) return { kind: 'icon', icon: NOTIFICATION_ICON[fallback] };
  const shown = people.named.slice(0, 2);
  return {
    kind: 'people',
    initials: shown.map((p) => p.initials),
    more: Math.max(0, people.total - shown.length),
  };
}

function singleAvatar(row: InboxRow): InboxAvatar {
  const person = inboxPerson(rowPersonName(row));
  return person
    ? { kind: 'people', initials: [person.initials], more: 0 }
    : { kind: 'icon', icon: NOTIFICATION_ICON[row.kind] };
}

function resultView(row: InboxRow, ctx: InboxTextContext): Pick<InboxEntryView, 'avatar' | 'placeLabel' | 'subtitle'> {
  const p = row.payload as NotificationPayload<'game_finished'>;
  const time = relTime(row.created_at, ctx);
  const trophy: InboxAvatar = { kind: 'icon', icon: NOTIFICATION_ICON.game_finished };
  const summary = ctx.resultByGame[p.game_id] ?? null;
  if (!summary || !ctx.finishedGameIds.includes(p.game_id)) {
    return { avatar: trophy, placeLabel: null, subtitle: [p.game_name, time].join(SEP) };
  }
  const badge = finishedResultBadge(summary, {
    leagueFlight: ctx.leagueFlightGameIds?.includes(p.game_id) ?? false,
  });
  // Matchplay, and (#2712) a league flight: words, no place disc.
  if (summary.kind === 'matchplay' || badge.key === 'result.approved') {
    return {
      avatar: trophy,
      placeLabel: null,
      subtitle: [p.game_name, ctx.tFinished(badge.key, badge.values), time].join(SEP),
    };
  }
  const isTeam = summary.kind === 'placement' && summary.isTeam;
  return {
    avatar: { kind: 'place', rank: summary.rank },
    placeLabel: ctx.tFinished(isTeam ? 'result.teamPlacement' : 'result.placement', {
      rank: summary.rank,
      fieldSize: summary.fieldSize,
    }),
    subtitle: [p.game_name, time].join(SEP),
  };
}

/**
 * Everything a row shows: title, subtitle, disc, target and button. One
 * function for all three sections, so the wording rules have one home.
 */
export function buildInboxEntryView(
  entry: InboxEntry,
  section: InboxSectionKey,
  ctx: InboxTextContext,
): InboxEntryView {
  const { t } = ctx;
  const base: InboxEntryView = {
    title: '',
    subtitle: '',
    subtitleIsFreeText: false,
    quote: null,
    body: null,
    cta: null,
    avatar: { kind: 'icon', icon: 'konvolutt' },
    placeLabel: null,
    destination: null,
    actionKey: null,
  };

  if (entry.type === 'group') {
    const people = groupPeople(entry.rows);
    const game = (entry.newest.payload as { game_name: string }).game_name;
    const destination = notificationDestination(entry.newest);
    if (section === 'action') {
      // Only approval requests group in KREVER HANDLING.
      return {
        ...base,
        title: t('board.approvalTitle', { count: people.total }),
        subtitle: [game, t('board.deliveredBy', { names: namesLine(people, ctx) })].join(SEP),
        avatar: peopleAvatar(people, entry.kind),
        destination,
        actionKey: 'review',
      };
    }
    const title =
      entry.kind === 'registration_request'
        ? t(entry.rows.every((r) => r.read_at == null) ? 'board.newSignups' : 'board.signups', {
            count: people.total,
          })
        : t('board.deliveredCount', { count: people.total });
    return {
      ...base,
      title,
      subtitle: [game, t('board.latest', { time: relTime(entry.newest.created_at, ctx) })].join(SEP),
      avatar: peopleAvatar(people, entry.kind),
      destination,
    };
  }

  const row = entry.row;
  const time = relTime(row.created_at, ctx);
  const short = inboxPerson(rowPersonName(row))?.short;
  const destination = notificationDestination(row);

  if (section === 'action') {
    const actionKey = inboxActionKey(row);
    if (row.kind === 'registration_request') {
      const p = row.payload as NotificationPayload<'registration_request'>;
      return {
        ...base,
        title: t('kinds.registrationRequest.title', {
          requesterName: short ?? t('somePlayerFallback'),
        }),
        subtitle: [
          p.game_name,
          p.team_name ? t('board.team', { teamName: p.team_name }) : null,
          teeOffLine(ctx.teeOffByGame[p.game_id], ctx, ctx.timezoneByGame?.[p.game_id]),
        ]
          .filter((part): part is string => Boolean(part))
          .join(SEP),
        quote: p.message?.trim() ? t('board.quoted', { message: p.message.trim() }) : null,
        avatar: singleAvatar(row),
        destination,
        actionKey,
      };
    }
    return { ...base, ...plainText(row, time, ctx, catalogText(row, t).title), avatar: singleAvatar(row), destination, actionKey };
  }

  switch (row.kind) {
    case 'peer_approval_request': {
      const p = row.payload as NotificationPayload<'peer_approval_request'>;
      return {
        ...base,
        title: t('board.deliveredOne', { name: short ?? t('somePlayerFallback') }),
        subtitle: [p.game_name, time].join(SEP),
        avatar: singleAvatar(row),
        destination,
      };
    }
    case 'registration_request': {
      const p = row.payload as NotificationPayload<'registration_request'>;
      return {
        ...base,
        title: t('board.signedUp', { name: short ?? t('somePlayerFallback') }),
        subtitle: [p.game_name, time].join(SEP),
        avatar: singleAvatar(row),
        destination,
      };
    }
    case 'friend_accepted': {
      const p = row.payload as NotificationPayload<'friend_accepted'>;
      const name = short ?? t('someoneFallback');
      return {
        ...base,
        title:
          p.via === 'link'
            ? t('board.friendViaLink', { name })
            : p.via === 'accept'
              ? t('board.friendViaAccept', { name })
              : t('kinds.friendAccepted.title', { actorName: name }),
        subtitle: time,
        avatar: singleAvatar(row),
        destination,
      };
    }
    case 'game_finished':
      return {
        ...base,
        title: t('kinds.gameFinished.title'),
        ...resultView(row, ctx),
        destination,
      };
    case 'product_update': {
      const p = row.payload as NotificationPayload<'product_update'>;
      return {
        ...base,
        title: p.title,
        subtitle: time,
        body: p.body,
        cta: p.link && p.cta_label ? { href: p.link, label: p.cta_label } : null,
        avatar: singleAvatar(row),
        destination,
      };
    }
    case 'idea_built':
      return {
        ...base,
        title: readTitle(row, t),
        ...ideaBuiltSubtitle(row, time),
        avatar: singleAvatar(row),
        destination,
      };
    case 'game_cancelled':
      return { ...base, ...cancelledText(row, time, t, ctx.locale), avatar: singleAvatar(row), destination };
    // #2800: the row names the player, but the disc is the trophy: it is the
    // brag that is news, not the person.
    case 'friend_achievement':
      return {
        ...base,
        ...plainText(row, time, ctx, catalogText(row, t).title),
        avatar: { kind: 'icon', icon: NOTIFICATION_ICON.friend_achievement },
        destination,
      };
    // #2894: the player is a stranger, so the title keeps the public name
    // («Marte L. fikk hole-in-one»), not the first name alone, and the disc
    // has the initials (the drawing, group 14).
    case 'rare_shot_shared':
      return {
        ...base,
        ...plainText(row, time, ctx, buildNotificationText(row.kind, row.payload, t).title),
        avatar: singleAvatar(row),
        destination,
      };
    default:
      return {
        ...base,
        ...plainText(row, time, ctx, readTitle(row, t)),
        avatar: singleAvatar(row),
        destination,
      };
  }
}

/**
 * #2481: who cancelled and when the round was, then the organiser's greeting
 * in full as the row's body: it is the reason, so it is not clipped.
 */
function cancelledText(
  row: InboxRow,
  time: string,
  t: NotificationTranslator,
  locale: AppLocale,
): Pick<InboxEntryView, 'title' | 'subtitle' | 'body'> {
  const p = row.payload as NotificationPayload<'game_cancelled'>;
  const organizer = inboxPerson(p.organizer_name)?.short ?? t('organizerFallback');
  return {
    title: catalogText(row, t).title,
    subtitle: [gameCancelledLine(p, organizer, t, locale), time].join(SEP),
    body: p.message ? t('board.quoted', { message: p.message }) : null,
  };
}

/**
 * #2568: the admin's line about what was built, clipped like other free text.
 * Rows from before #2568 have none and show just the time.
 */
function ideaBuiltSubtitle(
  row: InboxRow,
  time: string,
): Pick<InboxEntryView, 'subtitle' | 'subtitleIsFreeText'> {
  const { summary } = row.payload as NotificationPayload<'idea_built'>;
  return summary
    ? { subtitle: [summary, time].join(SEP), subtitleIsFreeText: true }
    : { subtitle: time, subtitleIsFreeText: false };
}

/** Title + `{kontekst} · {tid}` (or `{detalj} · {tid}` for the detail kinds). */
function plainText(
  row: InboxRow,
  time: string,
  ctx: InboxTextContext,
  title: string,
): Pick<InboxEntryView, 'title' | 'subtitle' | 'subtitleIsFreeText'> {
  if (showsDetail(row)) {
    return {
      title,
      subtitle: [catalogText(row, ctx.t, ctx.locale).detail, time].join(SEP),
      subtitleIsFreeText: FREE_TEXT_KINDS.has(row.kind),
    };
  }
  const context = contextName(row.payload);
  return { title, subtitle: context ? [context, time].join(SEP) : time, subtitleIsFreeText: false };
}
