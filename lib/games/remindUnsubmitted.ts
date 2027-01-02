import 'server-only';
import { cache } from 'react';
import { getAdminClient } from '@/lib/supabase/admin';
import { openRoundOf } from '@/lib/games/roundBundle';
import { sendDeliveryReminder } from '@/lib/notifications/deliveryReminder';
import {
  countUnremindable,
  selectDeliveryReminderTargets,
  type UnremindableCounts,
} from '@/lib/games/deliveryStatus';
import { holeCountForRange, isHoleInRange } from '@/lib/games/holeScope';
import type { HoleCounts } from '@/lib/games/finishGaps';
import { undeliveredBack9SiblingUserIds } from '@/lib/games/segmentSibling';
import { guestsNobodyDelivers } from '@/lib/games/flightDelivery';
import { filledHolesByPlayer } from '@/lib/games/filledHoles';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import { buildModeResultForGame } from '@/lib/scoring/buildModeResultForGame';
import { cardModeOf, isMatchplayFamily, type GameMode, type GameModeConfig } from '@/lib/scoring/modes/types';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';

// Purre-kjernen (#376 → #1891): ett hjem for «hvem er ferdig uten å ha levert,
// og send påminnelse til dem». Logikken bodde inni server-action-en
// `remindUnsubmittedPlayers` på admin-status-siden. Da appen skulle få samme
// knapp via `app/api/games/[id]/remind`, ville en kopi gitt regelen to hjem
// (AGENTS trap 4) — så den flyttet hit, og action-en ble en tynn wrapper.
//
// **Authz ligger hos kalleren.** Modulen leser og skriver med service-role-
// klienten og spør ALDRI hvem som ringer: den har ingen sesjon å spørre om.
// Hver kaller må ha gatet FØR den kaller hit —
//   - server-action: `requireAdmin` / `requireAdminOrCreator`
//   - HTTP-rute: `authenticatedUserId` + `gameOrganiserAccess` (lib/api/appAuth)
// Ny kaller uten en slik port = et endepunkt der hvem som helst kan utløse
// mail til andres spillere. Det er den ene feilen denne fila kan gjøre mulig.
//
// Hvorfor service-role og ikke RLS-klienten: ruter under `api/` ligger utenfor
// proxy-matcheren og har hverken cookie-sesjon eller RLS-klient. Skulle
// action-en beholdt RLS-klienten og ruta brukt admin, ville de to veiene kunnet
// se ulike spillere for samme spill — altså to regler igjen.

// Logg-prefikset følger med fra server-action-en (#376) med vilje: det er
// søkestrengen for purre-mail i Vercel-loggen (CLAUDE.md «Mail-debug»), og et
// navnebytte hadde gjort eksisterende feilsøkings-oppskrifter ugyldige.
const LOG_PREFIX = 'remindUnsubmittedPlayers';

type GameRow = {
  id: string;
  name: string;
  status: string;
  // DB type is `string`; games_game_mode_check (0111) constrains it to GameMode.
  game_mode: GameMode;
  mode_config: GameModeConfig;
  course_id: string;
  hole_from: number;
  hole_to: number;
  tournament_id: string | null;
  scheduled_tee_off_at: string | null;
  created_at: string | null;
  source_game_id: string | null;
  is_round_card: boolean;
};

type PlayerRow = {
  user_id: string;
  // #2017: groups the roster into teams so a teammate counts the captain's card.
  team_number: number | null;
  flight_number: number | null;
  submitted_at: string | null;
  withdrawn_at: string | null;
  deliver_reminder_sent_at: string | null;
  users: {
    email: string | null;
    name: string | null;
    locale: string | null;
    is_guest: boolean;
  } | null;
};

/**
 * Hvorfor purringen ikke lot seg kjøre. To verdier og ikke én, fordi ruta må
 * kunne svare 404 og 409 forskjellig; server-action-en kollapser dem igjen til
 * sin ene redirect (den har alltid gjort det).
 */
export type ReminderBlocked = { ok: false; reason: 'not_found' | 'not_active' };

export type ReminderPreview =
  | {
      ok: true;
      targets: number;
      /**
       * #2041: who `targets` counts. The admin status page marks exactly these
       * rows with ⚠️, so the marks and the count cannot disagree. Not part of
       * the app route's GET body, which whitelists its fields.
       */
      targetUserIds: string[];
      /**
       * #1933: the ones still owing a card whom `targets` leaves out, per
       * reason — so the sentence under the button can say why.
       */
      unremindable: UnremindableCounts;
      lastRemindedAt: string | null;
      /**
       * Holes entered by each active player without a card, and who has delivered
       * a card that lacks holes, for the finish pages. Both are empty for a match
       * that is won: the holes after that are not played.
       * For a cup match they are the round's: that is where its strokes are.
       */
      holes: HoleCounts;
    }
  | ReminderBlocked;

export type ReminderResult = { ok: true; reminded: number } | ReminderBlocked;

type ReminderContext = {
  ok: true;
  game: GameRow;
  targets: PlayerRow[];
  unremindable: UnremindableCounts;
  lastRemindedAt: string | null;
  holes: HoleCounts;
};

/**
 * «Sist noen fikk purring» for spillet: største `deliver_reminder_sent_at` over
 * ALLE spillerne, ikke bare dagens mål. Påminnelses-sveipen
 * (`runDeliveryReminderSweepForGame`, #2200) stempler den samme kolonnen, og en
 * spiller som ble purret og siden leverte er fortsatt et vitne om at det ble
 * purret.
 *
 * Sammenlignet som instant, ikke som streng: Postgres klipper etterfølgende
 * nuller i sekundbrøken, så to stempler kan ha ulik lengde. Returnerer den
 * ORIGINALE strengen — formateringen eies av flaten (appen må bruke sin egen
 * Oslo-formatering, aldri webbens parser, jf. Hermes-fella).
 */
function latestReminder(players: readonly PlayerRow[]): string | null {
  let latest: string | null = null;
  let latestMs = -Infinity;
  for (const p of players) {
    const raw = p.deliver_reminder_sent_at;
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isNaN(ms) || ms <= latestMs) continue;
    latest = raw;
    latestMs = ms;
  }
  return latest;
}

/**
 * Is this a match with a winner (or halved), however many holes are left? «No»
 * when the result cannot be read: the reminder and the holes still work without it.
 */
async function isDecidedMatch(admin: ReturnType<typeof getAdminClient>, game: GameRow): Promise<boolean> {
  if (!isMatchplayFamily(game.game_mode)) return false;
  try {
    const result = await buildModeResultForGame(admin, game);
    return result !== null && 'result' in result && result.result !== null;
  } catch (error) {
    console.error(`[${LOG_PREFIX}] could not read the result of the match`, error);
    return false;
  }
}

/**
 * Stegene `previewReminder` og `sendReminders` deler: hent spillet, sjekk at
 * det er aktivt, og regn ut hvem som skal purres. Én kropp, ikke to kopier —
 * ellers kunne knappens tall (preview) og hvem som faktisk fikk mail (send)
 * drevet fra hverandre.
 */
async function loadReminderContext(
  admin: ReturnType<typeof getAdminClient>,
  gameId: string,
): Promise<ReminderContext | ReminderBlocked> {
  const { data: game, error: gameError } = await admin
    .from('games')
    .select(
      'id, name, status, game_mode, mode_config, course_id, hole_from, hole_to, tournament_id, scheduled_tee_off_at, created_at, source_game_id, is_round_card',
    )
    .eq('id', gameId)
    .maybeSingle<GameRow>();

  // Audit 2026-11-20: error ≠ absence (#1445). A failed read throws, so the
  // page shows its error screen and the route a 500, not «not found» or a
  // false «nobody to remind».
  if (gameError) throw gameError;
  if (!game) return { ok: false, reason: 'not_found' };
  if (game.status !== 'active') return { ok: false, reason: 'not_active' };
  // #3174: the cards of a match are delivered on the round it reads, and only
  // while that is being played.
  if (game.source_game_id) {
    const round = await openRoundOf(admin, game);
    return round ? loadReminderContext(admin, round) : { ok: false, reason: 'not_active' };
  }

  // #1441: front9/back9-spill er «ferdig» ved 9 hull, ikke 18.
  const range = holeRangeForGame(game);
  const expectedHoles = holeCountForRange(range);

  const [playersRes, scoresRes] = await Promise.all([
    admin
      .from('game_players')
      .select(
        'user_id, team_number, flight_number, submitted_at, withdrawn_at, deliver_reminder_sent_at, users!game_players_user_id_fkey(email, name, locale, is_guest)',
      )
      .eq('game_id', gameId)
      .returns<PlayerRow[]>(),
    selectAllRowsResult(
      (from, to) =>
        admin
          .from('scores')
          .select('user_id, hole_number')
          .eq('game_id', gameId)
          .not('strokes', 'is', null)
          .order('id')
          .range(from, to)
          .returns<{ user_id: string; hole_number: number }[]>(),
      'remindUnsubmitted scores',
    ),
  ]);

  if (playersRes.error) throw playersRes.error;
  if (scoresRes.error) throw scoresRes.error;

  // Withdrawn players stay in on purpose: `filledHolesByPlayer` needs the whole
  // team to pick its row owner, and the target selection drops them itself.
  const players = playersRes.data ?? [];

  // #2017: in the one-ball formats the captain owns every team row, so counting
  // a player's OWN rows read the teammates as «not started» however far the team
  // had got. `filledHolesByPlayer` asks per hole who owns the row — the same
  // rule as the hole page and the Home card (#1538/#1577).
  const entered = filledHolesByPlayer({
    players,
    scores: (scoresRes.data ?? []).filter((row) => isHoleInRange(row.hole_number, range)),
    mode: cardModeOf(game.game_mode, game.mode_config),
  });

  // A match won on hole 14 is over, so nobody in it lacks holes. The result is only
  // read when someone does.
  const lacksHoles = players.some((p) => p.withdrawn_at == null && (entered.get(p.user_id) ?? 0) < expectedHoles);
  const decided = lacksHoles && (await isDecidedMatch(admin, game));
  const filledByUser = decided ? new Map(players.map((p) => [p.user_id, expectedHoles])) : entered;

  // #1466: on a split-cup front9 host, a player whose back9 sibling is still
  // undelivered is nagged via the back9 game (one delivery covers the whole
  // round). Exclude them here. The set has one home (#2200), shared with the
  // delivery-reminder sweep; non-split games skip it entirely.
  const undeliveredSiblingUserIds = await undeliveredBack9SiblingUserIds(admin, game);

  // #1009: gjester purres ikke — plassholder-adressen kan ikke motta mail, og
  // gjesten kan ikke levere selv. Kortet leveres av den som fører det, fra
  // lever-siden (#2200). #1466: front9-spillere med ulevert back9-søsken
  // ekskluderes (purres via back9).
  const selection = {
    players,
    filledByUser,
    expectedHoles,
    undeliveredSiblingUserIds,
    guestsAlone: guestsNobodyDelivers(
      players.map((p) => ({ ...p, is_guest: p.users?.is_guest === true })),
      game,
    ),
  };

  return {
    ok: true,
    game,
    targets: selectDeliveryReminderTargets(selection),
    unremindable: countUnremindable(selection),
    lastRemindedAt: latestReminder(players),
    holes: {
      total: expectedHoles,
      byUser: Object.fromEntries(
        players
          .filter((p) => !decided && p.submitted_at == null && p.withdrawn_at == null)
          .map((p) => [p.user_id, filledByUser.get(p.user_id) ?? 0]),
      ),
      shortCards: players
        .filter((p) => p.submitted_at != null && p.withdrawn_at == null)
        .filter((p) => (filledByUser.get(p.user_id) ?? 0) < expectedHoles)
        .map((p) => p.user_id),
    },
  };
}

/**
 * Hva en purring VILLE truffet nå, uten å sende noe: antall mål og når noen
 * sist ble purret. Flatene bruker tallet i selve knappeteksten («Purr på dem
 * som mangler (N)»), så det må komme fra nøyaktig samme utvalg som sendingen.
 *
 * `cache`: the finish pages ask from several components in one render.
 */
export const previewReminder = cache(async (gameId: string): Promise<ReminderPreview> => {
  const loaded = await loadReminderContext(getAdminClient(), gameId);
  if (!loaded.ok) return loaded;

  return {
    ok: true,
    targets: loaded.targets.length,
    targetUserIds: loaded.targets.map((p) => p.user_id),
    unremindable: loaded.unremindable,
    lastRemindedAt: loaded.lastRemindedAt,
    holes: loaded.holes,
  };
});

/**
 * Send påminnelse til alle som er ferdige uten å ha levert, og stempel dem.
 *
 * Bevisst uten idempotens-sperre (eiervalg #1891): arrangøren skal kunne purre
 * på nytt. Påminnelses-sveipen (#2200) har sin egen guard og bryr seg ikke om
 * denne.
 *
 * `reminded` is how many got it. Throws when there was someone to remind and
 * nobody did: then nothing was sent, and the organiser can press again.
 */
export async function sendReminders(gameId: string): Promise<ReminderResult> {
  const admin = getAdminClient();
  const loaded = await loadReminderContext(admin, gameId);
  if (!loaded.ok) return loaded;

  const { game, targets } = loaded;

  // Best-effort: én død adresse skal ikke stoppe resten, og aldri velte
  // kallerens flyt. `sendDeliveryReminder` svelger allerede sine egne feil —
  // allSettled er beltet i tillegg til selen.
  const sends = await Promise.allSettled(
    targets.map((p) =>
      sendDeliveryReminder({
        player: {
          userId: p.user_id,
          email: p.users?.email ?? null,
          name: p.users?.name ?? null,
          locale: p.users?.locale ?? null,
        },
        game: { id: game.id, name: game.name },
        logPrefix: LOG_PREFIX,
      }),
    ),
  );

  // Only the cards whose reminder landed are stamped: a failed one is left for
  // the sweep to try again.
  const landed = targets.filter(
    (_, i) => sends[i]!.status === 'fulfilled' && (sends[i] as PromiseFulfilledResult<boolean>).value !== false,
  );
  if (targets.length > 0 && landed.length === 0) throw new Error(`[${LOG_PREFIX}] no reminder landed`);
  if (landed.length > 0) {
    // Stemplet er påminnelses-sveipens engangs-guard (#2200): uten det ville
    // sveipen purre de samme kortene en gang til et kvarter etter.
    //
    // `.select()` fordi PostgREST svarer `error == null` på en update som traff
    // 0 rader (AGENTS trap 2). Men vi kaster IKKE på avvik: mailene er allerede
    // ute, og en 500 her ville fått arrangøren til å trykke igjen — altså
    // dobbel purring som straff for en bokføringsfeil. Logg i stedet, så
    // avviket er synlig i Vercel-loggen uten at svaret lyver.
    const { data: stamped, error } = await admin
      .from('game_players')
      .update({ deliver_reminder_sent_at: new Date().toISOString() })
      .eq('game_id', game.id)
      .in(
        'user_id',
        landed.map((t) => t.user_id),
      )
      .select('user_id');

    if (error || (stamped?.length ?? 0) < landed.length) {
      console.error(
        `[${LOG_PREFIX}] stamped ${stamped?.length ?? 0}/${landed.length} deliver_reminder_sent_at rows`,
        error,
      );
    }
  }

  return { ok: true, reminded: landed.length };
}
