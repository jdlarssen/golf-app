import 'server-only';
import type { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import { listKavalkadePlayerIds } from '@/lib/kavalkade/hasKavalkadeRound';
import { firstName } from '@/lib/firstName';
import { sendKavalkadeOpenNotification } from '@/lib/mail/kavalkadeOpenNotification';
import { chunkIds } from './inboxReads';
import { notify } from './notify';
import { usersWithPushDevice } from './push/pushDevices';

// «Kavalkaden er klar» (#3043 Del 4): the morning Kavalkaden opens, every
// player with a Kavalkade to open hears it once, with one way straight in
// (/kavalkade/{year}).
//
// Who: the players `listKavalkadePlayerIds` returns, the same rule as the link
// on Hjem (`hasFinishedRoundInKavalkadeYear`), minus guests and deleted
// accounts. A player without a finished round in the year gets nothing: no
// varsel, no push, no mail (the owner's «såfremt de har spilt en runde»).
//
// Once per player and year: the run reads who already has the row and sends
// to the rest, and the unique index from 0260 refuses a second row when two
// runs meet. `notify` then answers `inserted: false` and sends neither push
// nor mail. A row that did not land is read again after the sends: there now
// (another run wrote it) counts as `skipped`, still missing counts as
// `failed`, and the next run tries that player again (trap 2: the count is
// rows that landed, not the absence of an error).
//
// Mail follows the league rule (#2974): only to a player who is away and has
// no device to push to. Best-effort, like every mail here. At most
// `KAVALKADE_MAIL_CAP` mails per run: Resend's free plan sends 100 a day (#54),
// and the login codes go the same way, so the morning burst must leave room
// for them. A player over the cap keeps the inbox row and the link on Hjem.

type AdminClient = ReturnType<typeof getAdminClient>;

const LOG_PREFIX = 'kavalkadeOpen';

export type KavalkadeOpenResult = {
  /** Varsler that landed in this run. */
  sent: number;
  /** Rows another run wrote first. */
  skipped: number;
  /** Mails to players who are away with no device to push to. */
  mailed: number;
  /** Players whose varsel did not land; the next run tries them again. */
  failed: number;
};

/**
 * Mails per run, well under Resend's 100 a day (#54) so the login codes still
 * go on 24 December. A later run mails only the players whose varsel lands in
 * it (a retry after a row that did not land), so the day stays near the cap.
 */
export const KAVALKADE_MAIL_CAP = 50;

/** Players told in one go. Each `notify` is three reads and a push. */
const SEND_BATCH = 20;

/**
 * Sends the varsel to everyone with a Kavalkade in `year` who has not had it.
 * Throws when the list of players, accounts or rows cannot be read, so the
 * route answers 500 and the next run starts over. One failed send never
 * stops the others.
 */
export async function runKavalkadeOpenNotices(admin: AdminClient, year: number): Promise<KavalkadeOpenResult> {
  const result: KavalkadeOpenResult = { sent: 0, skipped: 0, mailed: 0, failed: 0 };
  const players = await listKavalkadePlayerIds(admin, year);
  const accounts = await activeAccounts(admin, players);
  const told = await playersTold(admin, year);
  const recipients = accounts.filter((id) => !told.has(id));

  const payload = { year };
  const away: string[] = [];
  const notLanded: string[] = [];
  for (const batch of chunkIds(recipients, SEND_BATCH)) {
    const results = await Promise.allSettled(
      batch.map((userId) => notify({ userId, kind: 'kavalkade_open', payload })),
    );
    results.forEach((r, i) => {
      const userId = batch[i]!;
      if (r.status === 'rejected') {
        console.error(`[${LOG_PREFIX}] varsel to ${userId} failed`, r.reason);
        result.failed += 1;
      } else if (r.value.inserted === false) {
        notLanded.push(userId);
      } else {
        result.sent += 1;
        if (r.value.shouldAlsoSendMail) away.push(userId);
      }
    });
  }

  if (notLanded.length > 0) {
    let toldNow = new Set<string>();
    try {
      toldNow = await playersTold(admin, year);
    } catch (err) {
      console.error(`[${LOG_PREFIX}] re-read failed, counting every row that did not land as failed`, err);
    }
    for (const userId of notLanded) {
      if (toldNow.has(userId)) {
        result.skipped += 1;
      } else {
        console.error(`[${LOG_PREFIX}] varsel to ${userId} did not land`);
        result.failed += 1;
      }
    }
  }

  result.mailed = await mailAwayPlayers(admin, away, year);
  return result;
}

/** `ids` minus guests and deleted accounts, in the same order. Throws on a failed read. */
async function activeAccounts(admin: AdminClient, ids: readonly string[]): Promise<string[]> {
  const active = new Set<string>();
  for (const slice of chunkIds(ids)) {
    const { data, error } = await admin
      .from('users')
      .select('id')
      .in('id', slice)
      .eq('is_guest', false)
      .is('deleted_at', null)
      .returns<{ id: string }[]>();
    if (error) throw new Error(`${LOG_PREFIX} accounts: ${error.message}`);
    for (const row of data ?? []) active.add(row.id);
  }
  return ids.filter((id) => active.has(id));
}

/** The players who already have the year's row. Throws on a failed read. */
async function playersTold(admin: AdminClient, year: number): Promise<Set<string>> {
  const rows = await selectAllRows(
    (from, to) =>
      admin
        .from('notifications')
        .select('id, user_id')
        .eq('kind', 'kavalkade_open')
        .eq('payload->>year', String(year))
        .order('id')
        .range(from, to)
        .returns<{ id: string; user_id: string }[]>(),
    `${LOG_PREFIX} told`,
  );
  return new Set(rows.map((row) => row.user_id));
}

type MailUser = { id: string; email: string | null; name: string | null; locale: string | null };

/**
 * The varsel as mail to the players in `away` who have no device to push to.
 * Returns how many mails went. Never throws: the varsler have landed whatever
 * happens here. A failed device read mails everyone away, as the league does.
 */
async function mailAwayPlayers(admin: AdminClient, away: readonly string[], year: number): Promise<number> {
  if (away.length === 0) return 0;
  try {
    let withDevice = new Set<string>();
    try {
      withDevice = await usersWithPushDevice(admin, away);
    } catch (err) {
      console.error(`[${LOG_PREFIX}] device read failed, mailing everyone away`, err);
    }
    const unpushed = away.filter((id) => !withDevice.has(id));
    const targets = unpushed.slice(0, KAVALKADE_MAIL_CAP);
    if (unpushed.length > targets.length) {
      console.info(`[${LOG_PREFIX}] mail cap reached, ${unpushed.length - targets.length} players get the varsel only`);
    }
    if (targets.length === 0) return 0;

    const users = new Map<string, MailUser>();
    for (const ids of chunkIds(targets)) {
      const { data, error } = await admin
        .from('users')
        .select('id, email, name, locale')
        .in('id', ids)
        .returns<MailUser[]>();
      if (error) throw new Error(`users: ${error.message}`);
      for (const user of data ?? []) users.set(user.id, user);
    }
    const toMail = targets.flatMap((id) => {
      const user = users.get(id);
      return user?.email ? [{ ...user, email: user.email }] : [];
    });

    const results = await Promise.allSettled(
      toMail.map((user) =>
        sendKavalkadeOpenNotification({
          to: user.email,
          name: firstName(user.name),
          locale: user.locale,
          year,
        }),
      ),
    );
    let mailed = 0;
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        console.error(`[${LOG_PREFIX}] mail to ${toMail[i]!.id} failed`, r.reason);
      } else {
        mailed += 1;
      }
    });
    return mailed;
  } catch (err) {
    console.error(`[${LOG_PREFIX}] mail failed`, err);
    return 0;
  }
}
