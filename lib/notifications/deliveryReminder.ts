import 'server-only';
import type { getAdminClient } from '@/lib/supabase/admin';
import { firstName } from '@/lib/firstName';
import { sendDeliverReminderNotification } from '@/lib/mail/deliverReminderNotification';
import {
  deliveryReminderGroups,
  type SweepPlayer,
  type SweepScore,
} from '@/lib/games/deliveryReminderSweep';
import { undeliveredBack9SiblingUserIds } from '@/lib/games/segmentSibling';
import { undeliveredFrontNineCards } from '@/lib/games/segmentCards';
import { isDecidedGame, type ReadingMatch } from '@/lib/games/decidedMatch';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import { notify } from './notify';

/**
 * Delt primitiv for leverings-påminnelse (#376): in-app `deliver_reminder`-
 * varsel + betinget off-app-mail. Brukes av både sveipen
 * (`runDeliveryReminderSweepForGame`, #2200) og admin-purringen
 * (`remindUnsubmittedPlayers`).
 *
 * #2200: `othersCount` > 0 betyr at påminnelsen gjelder kort mottakeren har
 * ført for andre. Da får varselet `others_count` og mailen sin egen ordlyd.
 * #2759: `cardUserIds` er alle kortene påminnelsen gjelder, så raden i innboksen
 * står til akkurat de er levert. Sendes bare sammen med `othersCount`: ellers er
 * det mottakerens eget kort, og raden følger det.
 *
 * #2814: `markerName` betyr at en flightkamerat i en simulatorliga har ført
 * mottakerens kort og overlevert det. Varselet får `marker_name` og sin egen
 * tekst; det gjelder mottakerens eget kort, så raden følger det.
 *
 * Svarer true når varselet i appen kom inn, false ellers (#2814: overleveringen
 * stempler bare kortene som faktisk fikk varselet). Mailen påvirker ikke svaret.
 *
 * In-app-først: vi sender alltid in-app (via notify), og maler kun til
 * off-app-spillere (`shouldAlsoSendMail`). Best-effort — feiler stille i
 * console.error, kaster aldri, så parent-flyten (render/server-action) aldri
 * blokkeres. Defaulter til ingen mail hvis in-app-varselet ikke gikk gjennom
 * (samme rasjonale som inni notify() — vi vil ikke maile uten in-app).
 */
export async function sendDeliveryReminder(opts: {
  player: { userId: string; email: string | null; name: string | null; locale?: string | null };
  game: { id: string; name: string };
  logPrefix: string;
  othersCount?: number;
  cardUserIds?: readonly string[];
  markerName?: string | null;
}): Promise<boolean> {
  const { player, game, logPrefix } = opts;
  const othersCount = opts.othersCount ?? 0;

  let shouldMail = false;
  try {
    const r = await notify({
      userId: player.userId,
      kind: 'deliver_reminder',
      payload: {
        game_id: game.id,
        game_name: game.name,
        ...(othersCount > 0
          ? { others_count: othersCount, ...(opts.cardUserIds ? { card_user_ids: [...opts.cardUserIds] } : {}) }
          : {}),
        ...(opts.markerName ? { marker_name: opts.markerName } : {}),
      },
    });
    shouldMail = r.shouldAlsoSendMail;
    // #2814: the in-app row is the reminder; when it did not land, say so.
    if (r.inserted === false) return false;
  } catch (e) {
    console.error(`[${logPrefix}] deliver_reminder notify failed`, e);
    return false;
  }

  if (shouldMail && player.email) {
    try {
      await sendDeliverReminderNotification({
        to: player.email,
        playerFirstName: firstName(player.name),
        gameName: game.name,
        gameId: game.id,
        locale: player.locale ?? null,
        forKeptCards: othersCount > 0,
      });
    } catch (e) {
      console.error(`[${logPrefix}] deliver_reminder mail failed`, e);
    }
  }
  return true;
}

/** Spillet sveipen går over — lest av ruta, sendt inn her. */
export type SweepGame = {
  id: string;
  name: string;
  game_mode: GameMode;
  mode_config: GameModeConfig;
  course_id: string;
  hole_from: number;
  hole_to: number;
  source_game_id: string | null;
  is_round_card: boolean;
  tournament_id: string | null;
  scheduled_tee_off_at: string | null;
  created_at: string | null;
};

type SweepRosterRow = Omit<SweepPlayer, 'is_guest'> & {
  users: {
    email: string | null;
    name: string | null;
    locale: string | null;
    is_guest: boolean;
  } | null;
};

const SWEEP_LOG_PREFIX = 'deliveryReminderSweep';

/**
 * Sveipen for ett spill (#2200 del 2): les rosteret og slagene, spør
 * mottakerregelen (`deliveryReminderGroups`), og send én påminnelse per
 * mottaker for kortene hen kan levere.
 *
 * Hver påminnelse går etter et atomisk vinn-raden-krav: `deliver_reminder_sent_at`
 * settes bare på kort som fortsatt er upurret, ulevert og ikke trukket. Bare
 * kortene kravet vant, teller; vant det ingen, sendes ingenting. To kjøringer
 * samtidig, eller en kjøring nr. 2, sender derfor ikke noe to ganger, og hvert
 * kort purres én gang (eierens svar 2026-09-27: «Et kvarter, én gang»).
 * Kom ikke varselet inn, ryddes stempelet igjen, så neste sveip prøver på nytt.
 *
 * `matches`: matchene som leser slagene fra rundekortet (`matchesReading`). Ruta slår dem
 * opp én gang for alle spillene. `null` betyr at oppslaget feilet.
 *
 * Kaster ved en feilet lesing. Ruta fanger det per spill, så ett spill aldri
 * koster de andre påminnelsen. Selve sendingen er best-effort
 * (`sendDeliveryReminder`).
 */
export async function runDeliveryReminderSweepForGame(
  admin: ReturnType<typeof getAdminClient>,
  game: SweepGame,
  now: number,
  matches: readonly ReadingMatch[] | null,
): Promise<{ reminded: number }> {
  const { data: roster, error: rosterError } = await admin
    .from('game_players')
    .select(
      'user_id, team_number, flight_number, submitted_at, withdrawn_at, deliver_reminder_sent_at, marker_user_id, users!game_players_user_id_fkey(email, name, locale, is_guest)',
    )
    .eq('game_id', game.id)
    .returns<SweepRosterRow[]>();
  if (rosterError) throw new Error(`${SWEEP_LOG_PREFIX} roster: ${rosterError.message}`);

  const scores = await selectAllRows(
    (from, to) =>
      admin
        .from('scores')
        .select('user_id, hole_number, strokes, entered_by, updated_at, client_updated_at')
        .eq('game_id', game.id)
        .not('strokes', 'is', null)
        .order('id')
        .range(from, to)
        .returns<SweepScore[]>(),
    `${SWEEP_LOG_PREFIX} scores`,
  );

  const rows = roster ?? [];
  const players: SweepPlayer[] = rows.map((r) => ({
    user_id: r.user_id,
    team_number: r.team_number,
    flight_number: r.flight_number,
    submitted_at: r.submitted_at,
    withdrawn_at: r.withdrawn_at,
    deliver_reminder_sent_at: r.deliver_reminder_sent_at,
    // #2814: a card handed over in a simulator league has the one who kept it
    // as marker. The delivery rule then leaves it out of their cards, so the
    // reminder goes to the owner.
    marker_user_id: r.marker_user_id ?? null,
    is_guest: r.users?.is_guest ?? false,
  }));
  const sweep = {
    players,
    scores,
    game: {
      game_mode: game.game_mode,
      mode_config: game.mode_config,
      hole_from: game.hole_from,
      hole_to: game.hole_to,
      tournament_id: game.tournament_id,
      source_game_id: game.source_game_id,
      is_round_card: game.is_round_card,
    },
    now,
    undeliveredSiblingUserIds: await undeliveredBack9SiblingUserIds(admin, game),
    frontNineCards: await undeliveredFrontNineCards(admin, game),
  };
  // #3174: a match won with holes left is over, as on «Avslutt», and so is a round
  // card when all its matches are (`isDecidedGame`). The result is read
  // only when it adds a card: a full card is reminded about either way.
  const full = deliveryReminderGroups(sweep);
  const ifDecided = deliveryReminderGroups({ ...sweep, decided: true });
  const cardCount = (list: typeof full) => list.flatMap((group) => group.cardUserIds).length;
  const active = players.filter((p) => p.withdrawn_at == null).map((p) => p.user_id);
  const groups =
    cardCount(ifDecided) > cardCount(full) && (await isDecidedGame(admin, game, active, matches)) ? ifDecided : full;

  const stamp = new Date(now).toISOString();
  let reminded = 0;
  for (const group of groups) {
    const { data: won, error: claimError } = await admin
      .from('game_players')
      .update({ deliver_reminder_sent_at: stamp })
      .eq('game_id', game.id)
      .in('user_id', group.cardUserIds)
      .is('deliver_reminder_sent_at', null)
      .is('submitted_at', null)
      .is('withdrawn_at', null)
      .select('user_id');
    if (claimError) {
      console.error(`[${SWEEP_LOG_PREFIX}] reminder claim failed`, {
        gameId: game.id,
        recipientId: group.recipientId,
        error: claimError,
      });
      continue;
    }
    const wonIds = new Set((won ?? []).map((r) => r.user_id));
    if (wonIds.size === 0) continue;

    const recipient = rows.find((r) => r.user_id === group.recipientId)?.users;
    const delivered = await sendDeliveryReminder({
      player: {
        userId: group.recipientId,
        email: recipient?.email ?? null,
        name: recipient?.name ?? null,
        locale: recipient?.locale ?? null,
      },
      game: { id: game.id, name: game.name },
      logPrefix: SWEEP_LOG_PREFIX,
      othersCount: group.otherCardUserIds.filter((id) => wonIds.has(id)).length,
      cardUserIds: [...wonIds],
    });
    if (!delivered) {
      // The in-app row did not land, so nobody was reminded. Give the cards
      // back (only this run's own stamp), and the next sweep tries again.
      const { error: releaseError } = await admin
        .from('game_players')
        .update({ deliver_reminder_sent_at: null })
        .eq('game_id', game.id)
        .in('user_id', [...wonIds])
        .eq('deliver_reminder_sent_at', stamp);
      if (releaseError) {
        console.error(`[${SWEEP_LOG_PREFIX}] reminder release failed`, {
          gameId: game.id,
          recipientId: group.recipientId,
          error: releaseError,
        });
      }
      continue;
    }
    reminded += 1;
  }
  return { reminded };
}
