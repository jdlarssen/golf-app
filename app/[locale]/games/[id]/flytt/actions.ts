'use server';

import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdminOrCreator } from '@/lib/admin/auth';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { isTeeOffInPast } from '@/lib/games/gamePayload';
import { isTeeOffMove, movedTeeOffIso } from '@/lib/games/moveGameChoices';
import { timeInCupSetup } from '@/lib/games/roundBundle';
import { expectAffected, NoRowsAffectedError } from '@/lib/supabase/affectedRows';
import { notifyGameMoved } from '@/lib/notifications/notifyGameMoved';
import { resolveTimeZone } from '@/lib/format/zoneTime';

/**
 * «Flytt og si fra» (#2480): writes the new tee-off and, with «Si fra til
 * gjengen» on, tells the roster (`notifyGameMoved`, best-effort).
 *
 * `requireAdminOrCreator` is the gate, the same as the page's. The day and
 * time are read on the round's clock (`games.timezone`, #3099); the zone is
 * never written here. The write uses
 * the caller's client, so RLS decides as it does for «Rediger». Only
 * `scheduled_tee_off_at` changes, and only while the game is still scheduled
 * (with it, the evening varsel's stamp is cleared, #2483, so the organiser
 * hears the status again the evening before the new day):
 * a round that started while the page was open is not among the written rows
 * and lands on «kan ikke redigeres» (trap 2: 0 rows is a refusal, not a
 * success). The matches that read the round move in the same write, and are put
 * back when the round itself had started (#3174): a refusal changes nothing. A
 * match is never moved alone, and a round with matches on it in a draft cup is moved in the cup's
 * setup (`timeInCupSetup`). The same time as before, or a round with no tee-off
 * to move, writes nothing and tells nobody (`isTeeOffMove`).
 */
export async function moveGameAction(gameId: string, formData: FormData) {
  const locale = await getLocale();
  const supabase = await getServerClient();
  const ctx = await requireAdminOrCreator(supabase, gameId);
  const movePath = `/games/${gameId}/flytt`;
  const detailBase = ctx.isAdmin ? `/admin/games/${gameId}` : `/games/${gameId}`;

  const { data: current, error: readError } = await supabase
    .from('games')
    .select('status, scheduled_tee_off_at, timezone, is_round_card, source_game_id, tournaments(status)')
    .eq('id', gameId)
    .maybeSingle<{
      status: string;
      scheduled_tee_off_at: string | null;
      timezone: string;
      is_round_card: boolean;
      source_game_id: string | null;
      tournaments: { status: string } | null;
    }>();
  if (readError) throw readError;
  if (current?.source_game_id) redirect({ href: `/games/${current.source_game_id}/flytt`, locale });
  if (!current || current.status !== 'scheduled') {
    redirect({ href: `${detailBase}?error=not_editable`, locale });
  }
  if (await timeInCupSetup(supabase, gameId, current)) redirect({ href: `${detailBase}?error=card_time_in_setup`, locale });

  // #3099: the day and time are on the round's clock, not the browser's.
  const teeOffAt = movedTeeOffIso(
    String(formData.get('day') ?? '').trim(),
    String(formData.get('time') ?? '').trim(),
    resolveTimeZone(current.timezone),
  );
  if (!teeOffAt) redirect({ href: `${movePath}?error=invalid`, locale });
  // The shared guard of create and edit (#902), so the three agree.
  if (isTeeOffInPast(teeOffAt)) redirect({ href: `${movePath}?error=in_past`, locale });
  // The same time, or a round without a tee-off (nothing to move; it gets
  // its first one in «Rediger», a round card in the cup's setup): no write,
  // nobody told.
  if (!isTeeOffMove(current.scheduled_tee_off_at, teeOffAt)) {
    redirect({ href: detailBase, locale });
  }

  let movedIds: string[];
  try {
    movedIds = expectAffected(
      await supabase
        .from('games')
        // #2483, #2450: the evening varsler come again the evening before the new day.
        .update({
          scheduled_tee_off_at: teeOffAt,
          organizer_evening_notice_sent_at: null,
          player_evening_reminder_sent_at: null,
        })
        // #3174: the matches that read this game's strokes start with it. The
        // cron starts what is due, so one left behind would start before it.
        .or(`id.eq.${gameId},source_game_id.eq.${gameId}`)
        .eq('status', 'scheduled')
        .select('id'),
      'moveGameAction',
    ).map((row) => row.id);
  } catch (err) {
    if (err instanceof NoRowsAffectedError) {
      redirect({ href: `${detailBase}?error=not_editable`, locale });
    }
    throw err;
  }
  for (const id of movedIds) expireGameCache(id);
  // #3174: the round started after it was read, so only its matches were hit.
  // A match has the time of its round (`buildFlightIndex`, cupPlanPropagation),
  // and no evening varsel of its own, so the time is all there is to put back.
  if (!movedIds.includes(gameId)) {
    expectAffected(
      await supabase
        .from('games')
        .update({ scheduled_tee_off_at: current.scheduled_tee_off_at })
        .in('id', movedIds)
        .select('id'),
      'moveGameAction.undo',
    );
    for (const id of movedIds) expireGameCache(id);
    redirect({ href: `${detailBase}?error=not_editable`, locale });
  }

  let told = false;
  if (formData.get('notify') === '1') {
    const { notified } = await notifyGameMoved({
      gameId,
      actorUserId: ctx.userId,
      teeOffAt,
      courseChanged: false,
    });
    told = notified.length > 0;
  }

  redirect({ href: `${detailBase}?status=${told ? 'moved_told' : 'moved'}`, locale });
}
