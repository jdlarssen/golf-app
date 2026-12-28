/**
 * What the reviewer made themselves (#3041): rounds, cups, leagues and position answers.
 * An open round would block «Slett konto» for the next reviewer.
 */

/** Throws on any PostgREST error, and on a page that may be cut (1000 rows). */
export function ok(label, { data, error }) {
  if (error) throw new Error(`${label}: ${error.message}${error.details ? ` — ${error.details}` : ''}`);
  if ((data?.length ?? 0) >= 1000) throw new Error(`${label}: 1000 rader eller flere, lista kan være kuttet`);
  return data ?? [];
}

const ids = (rows) => rows.map((r) => r.id);

/** Stands in when the reviewer deleted the account: no row has this id. */
export const NO_ACCOUNT = '00000000-0000-0000-0000-000000000000';

/** A guest who was sent the result has a real address (lib/games/guestEmail.ts), and is somebody. */
export const isUnclaimedGuest = (u) => u.is_guest && u.email.toLowerCase().endsWith('@guest.tornygolf.no');

/** Which rows go, and why the reset must stop. A demo name exempts nothing. */
export function planCleanup({ reviewUserId, allowedIds, deletedIds, knownRoundIds, games, flights, cups, leagues, members }) {
  const withOthers = 'andre enn kontrolløren, demo-spilleren og gjester er med eller invitert';
  const plan = { games, flights, cups, leagues, stops: [] };
  for (const r of [...games, ...cups, ...leagues]) {
    let reason = null;
    if (r.created_by !== reviewUserId) reason = 'laget av en annen enn kontrolløren';
    else if (members.some((m) => m.of === r.id && !allowedIds.has(m.user_id))) reason = withOthers;
    else if (r.tournament_id && !ids(cups).includes(r.tournament_id)) reason = 'hører til en cup kontrolløren ikke eier';
    else if (r.league_round_id && !knownRoundIds.has(r.league_round_id)) reason = 'hører til en liga kontrolløren ikke eier';
    if (reason) plan.stops.push({ id: r.id, reason });
  }
  // Flights an earlier reviewer left in the demo league: step 6 deletes them.
  for (const { id } of flights) {
    if (members.some((m) => m.of === id && !allowedIds.has(m.user_id) && !deletedIds.has(m.user_id))) plan.stops.push({ id, reason: withOthers });
  }
  return plan;
}

/**
 * Stops when the address belongs to somebody else: everything the account made is
 * about to be deleted. A reviewer may have changed the name, so only that stop
 * gives way to `--bekreft-konto`.
 */
function accountStops(account, { reviewUserId, organizerId, reviewName, accountConfirmed }) {
  const reasons = [];
  if (account?.is_admin) reasons.push('er administrator');
  if (reviewUserId === organizerId) reasons.push('er arrangøren av demo-rundene');
  if (account?.name !== reviewName && !accountConfirmed) reasons.push(`heter ikke «${reviewName}»`);
  return reasons.map((reason) => ({ id: 'kontoen', reason }));
}

/** Reads everything `planCleanup` and `--vis` need. Writes nothing. */
export async function loadCleanup(db, { reviewUserId, demoPlayerId, organizerId, demoNames, reviewName, accountConfirmed = false }) {
  const made = async (table, columns = 'id, name, status, created_by') =>
    ok(`les ${table}`, await db.from(table).select(columns).eq('created_by', reviewUserId));
  const cups = await made('tournaments');
  const leagues = await made('leagues');
  const demoLeagues = ok('les demo-ligaen', await db.from('leagues').select('id').eq('created_by', organizerId).in('name', demoNames));
  const rounds = ok('les league_rounds', await db.from('league_rounds').select('id, league_id').in('league_id', ids([...leagues, ...demoLeagues])));
  const ownRounds = rounds.filter((r) => ids(leagues).includes(r.league_id));

  // Also what others made in these cups, leagues and rounds: a delete would reach it.
  const columns = 'id, name, status, created_by, tournament_id, league_round_id, source_game_id';
  const games = new Map((await made('games', columns)).map((g) => [g.id, g]));
  for (const [column, parents] of [['tournament_id', ids(cups)], ['league_round_id', ids(ownRounds)], ['source_game_id', [...games.keys()]]]) {
    for (const g of ok(`les games på ${column}`, await db.from('games').select(columns).in(column, parents))) games.set(g.id, g);
  }

  const demoRounds = ids(rounds.filter((r) => !ownRounds.includes(r)));
  const flights = ok('les flightene i demo-ligaen', await db.from('games').select(columns).in('league_round_id', demoRounds)).filter((g) => !games.has(g.id));

  const members = [];
  const gameIds = [...games.keys(), ...ids(flights)];
  for (const [table, key, parents] of [
    ['game_players', 'game_id', gameIds],
    ['game_registration_requests', 'game_id', gameIds],
    ['tournament_participants', 'tournament_id', ids(cups)],
    ['league_players', 'league_id', ids(leagues)],
  ]) {
    const rows = ok(`les ${table}`, await db.from(table).select(`${key}, user_id`).in(key, parents));
    members.push(...rows.map((r) => ({ of: r[key], user_id: r.user_id })));
  }
  const users = ok('les deltakerne', await db.from('users').select('id, is_guest, email, deleted_at').in('id', [...new Set(members.map((m) => m.user_id))]));
  const allowedIds = new Set([reviewUserId, demoPlayerId, ...ids(users.filter(isUnclaimedGuest))]);
  const deletedIds = new Set(ids(users.filter((u) => u.deleted_at)));
  const invited = ok('les invitasjonene', await db.from('invitations').select('game_id').in('game_id', gameIds));
  members.push(...invited.map((r) => ({ of: r.game_id, user_id: 'invitert' })));
  const positions = ok(
    'les posisjonssvarene',
    await db.from('course_position_reports').select('course_id, created_at, courses(name, position_source, position_checked_at)').eq('user_id', reviewUserId),
  );
  const knownRoundIds = new Set(ids(rounds));
  const plan = planCleanup({ reviewUserId, allowedIds, deletedIds, knownRoundIds, games: [...games.values()], flights, cups, leagues, members });
  let account = null;
  if (reviewUserId !== NO_ACCOUNT) {
    const [row] = ok('les kontoen', await db.from('users').select('name, is_admin').eq('id', reviewUserId));
    plan.stops.unshift(...accountStops(row, { reviewUserId, organizerId, reviewName, accountConfirmed }));
    account = { name: row?.name ?? null };
  }
  const off = ok('les del sjeldne slag', await db.from('notification_preferences').select('user_id').eq('share_rare_shots', false).in('user_id', [...allowedIds].filter(Boolean)));
  const clubBlocks = ok('les klubbene', await db.rpc('is_sole_club_owner', { p_user_id: reviewUserId }, { get: true })) === true;
  return { account, plan, positions, clubBlocks, rareShots: { reviewer: !off.some((r) => r.user_id === reviewUserId), demoPlayer: !off.some((r) => r.user_id === demoPlayerId) } };
}

/** The list, for `--vis` and for the log. A place the players settled after an answer may be the reviewer's. */
export function cleanupLines({ account, plan, positions, clubBlocks, rareShots }) {
  const lines = [['Runde', plan.games], ['Flight i demo-ligaen', plan.flights], ['Cup', plan.cups], ['Liga', plan.leagues]].flatMap(([kind, rows]) => rows.map((r) => `${kind}: «${r.name}» (${r.id}), ${r.status}`));
  for (const { course_id: id, created_at: at, courses: c } of positions) {
    const moved = c?.position_source === 'players' && new Date(c.position_checked_at) >= new Date(at);
    lines.push(`Posisjonssvar: ${c?.name} (${id})${moved ? ' — svaret kan ha flyttet banen, sjekk stedet for hånd' : ''}`);
  }
  if (lines.length === 0) lines.push('Fant ikke noe kontrolløren har laget. Ingenting å slette.');
  if (clubBlocks) lines.push('Klubb: kontrolløren er eneste eier av en klubb med andre medlemmer. «Slett konto» er sperret til det er ryddet.');
  lines.push(`Del sjeldne slag: kontrolløren ${rareShots.reviewer ? 'på' : 'av'}, demo-spilleren ${rareShots.demoPlayer ? 'på' : 'av'}`);
  if (account) lines.unshift(`Kontoens navn: ${account.name ? `«${account.name}»` : '(uten navn)'}`);
  return [...lines, ...plan.stops.map((s) => `STOPP: ${s.id}, ${s.reason}`)];
}

/** Same order as the app: the rounds, then the cup or the league (deleteCupCore, deleteLeague). */
export async function deleteOwned(db, plan, reviewUserId) {
  if (plan.stops.length > 0) throw new Error(`Sletter ingenting: ${plan.stops.map((s) => `${s.id} (${s.reason})`).join(', ')}`);
  // First, as the next run no longer knows the rounds (`archiveNotificationsForGame`).
  const now = new Date().toISOString();
  for (const { id } of plan.games) {
    ok('arkiver varsler', await db.from('notifications').update({ archived_at: now, read_at: now }).eq('payload->>game_id', id).is('archived_at', null).select('user_id'));
  }
  // Matches made from a round follow it (FK cascade, 0151).
  const hosts = plan.games.filter((g) => !ids(plan.games).includes(g.source_game_id));
  for (const [table, rows] of [['games', hosts], ['tournaments', plan.cups], ['leagues', plan.leagues]]) {
    if (rows.length === 0) continue;
    const gone = ok(`slett ${table}`, await db.from(table).delete().in('id', ids(rows)).eq('created_by', reviewUserId).select('id'));
    if (gone.length !== rows.length) throw new Error(`slett ${table}: traff ${gone.length} rader, forventet ${rows.length}`);
  }
  ok('slett posisjonssvarene', await db.from('course_position_reports').delete().eq('user_id', reviewUserId).select('course_id'));
}

/** A hole in one by the reviewer must not notify every user (notifyEveryoneOfRareShots). */
export async function turnOffRareShots(db, userIds) {
  const users = ok('les kontoene', await db.from('users').select('id, is_guest').in('id', userIds));
  const accounts = userIds.filter((id) => !users.some((u) => u.id === id && u.is_guest));
  const rows = accounts.map((id) => ({ user_id: id, share_rare_shots: false }));
  ok('slå av del sjeldne slag', await db.from('notification_preferences').upsert(rows, { onConflict: 'user_id' }).select('user_id'));
  const saved = ok('les del sjeldne slag', await db.from('notification_preferences').select('user_id, share_rare_shots').in('user_id', accounts));
  const stillOn = accounts.filter((id) => !saved.some((s) => s.user_id === id && s.share_rare_shots === false));
  if (stillOn.length > 0) throw new Error(`del sjeldne slag står fortsatt på for ${stillOn.join(', ')}`);
}
