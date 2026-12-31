import 'server-only';
import { getTranslations } from 'next-intl/server';
import {
  holesMissingFor,
  missingScoresText,
  openHoleNotes,
  pointsAfterWithdrawal,
  withdrawalText,
  type MixedRoundT,
  type PlayerLeaving,
  type RoundToLeave,
} from '@/lib/leaderboard/mixedRoundText';
import { buildModeResultForGame } from '@/lib/scoring/buildModeResultForGame';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';
import { isFourSeat } from './fourSeats';
import { readMixedRoundConfig } from './mixedRound';

export interface WithdrawalNotes {
  /** The page for one player: what happens, and the holes they lack a score on. */
  dialog: (player: PlayerLeaving) => { text: string; missing: string | null };
  /** A list where any of `players` can be withdrawn, and the round goes on. */
  playing: (players: readonly PlayerLeaving[]) => PlayerListNotes;
  /** The same when the round ends with it. The page is written before anybody is ticked. */
  ending: (players: readonly PlayerLeaving[]) => PlayerListNotes;
  /** Only the holes, where nobody can be withdrawn. */
  missing: (players: readonly PlayerLeaving[]) => string[];
}

interface PlayerListNotes {
  text: string;
  notes: string[];
}

/**
 * Byttelag (#3209): what the web says before somebody withdraws or the round ends.
 * The caller has checked that the reader plays in the game or runs it. A failed
 * read asks for the scores without a name and promises no hole: silence would
 * mean that nobody lacks one.
 */
export async function withdrawalNotes(game: { id: string; mode_config: unknown }): Promise<WithdrawalNotes> {
  const t = await mixedRoundT();
  const round = await readRound(game);
  const { scores } = round;
  const delivered = new Set(round.players.filter((p) => p.delivered).map((p) => p.userId));

  const missing = ({ userId, name }: PlayerLeaving) =>
    scores && missingScoresText(holesMissingFor(scores, userId), name, t, delivered.has(userId));
  const missingIn = (players: readonly PlayerLeaving[]) =>
    scores === null && players.length > 0
      ? [t('withdraw.scoresFirst')]
      : players.flatMap((player) => missing(player) ?? []);

  const listOf = (players: readonly PlayerLeaving[], ending: boolean): PlayerListNotes => {
    const losses = players.map((player) => pointsAfterWithdrawal(round, player, t, { ending }));
    const text = t('withdraw.ending', { lost: losses.some((points) => points !== null) ? 'yes' : 'no' });
    if (scores === null) return { text, notes: missingIn(players) };
    const notes = players.flatMap((player, i) => {
      const points = losses[i];
      const who = { who: player.name === null ? 'you' : 'other', name: player.name ?? '' };
      const lines = [missing(player), points && t('withdraw.points.ifWithdrawn', { ...who, points })];
      return lines.filter(Boolean).join(' ') || [];
    });
    if (round.config?.withdrawal === 'stop') {
      // Then the points end where the first of them ended.
      const several = losses.filter((points) => points !== null).length > 1;
      return { text, notes: several ? [...notes, t('withdraw.points.several')] : notes };
    }
    // With one left, the holes the others lack a score on give no points to anyone.
    const active = round.players.filter((p) => !p.withdrawn && isFourSeat(p.seat)).length;
    const canLeaveOne = ending && active > 2 && players.length >= active - 1 && losses.some((points) => points !== null);
    return { text, notes: canLeaveOne ? [...notes, t('withdraw.points.allButOne')] : notes };
  };

  return {
    dialog: (player) => ({ text: withdrawalText(round, player, t), missing: missingIn([player])[0] ?? null }),
    missing: missingIn,
    playing: (players) => listOf(players, false),
    ending: (players) => listOf(players, true),
  };
}

/**
 * Every card is in: what the holes without enough scores cost when the round is
 * finished. It reads the scored round, since the strokes a player gets decide
 * whether a part is won. A failed read asks for the scores without a name.
 */
export async function openHoleLines(
  game: { id: string; mode_config: unknown; course_id: string; hole_from: number; hole_to: number },
  nameOf: (userId: string) => string,
): Promise<string[]> {
  const t = await mixedRoundT();
  const config = readMixedRoundConfig(game.mode_config);
  if (config === null) return [];
  const [round, result] = await Promise.all([
    readRound(game),
    buildModeResultForGame(getAdminClient(), {
      ...game,
      game_mode: 'mixed_round',
      mode_config: config,
      source_game_id: null,
    }).catch((error: unknown) => {
      console.error('[openHoleLines] read failed', error);
      return null;
    }),
  ]);
  if (round.scores === null || result?.kind !== 'mixed_round') return [t('withdraw.scoresFirst')];
  return openHoleNotes(result, round, nameOf, t);
}

async function mixedRoundT(): Promise<MixedRoundT> {
  const next = await getTranslations('mixedRound');
  return (key, values) => next(key as Parameters<typeof next>[0], values);
}

async function readRound({ id, mode_config }: { id: string; mode_config: unknown }): Promise<RoundToLeave> {
  const [scores, players] = await Promise.all([
    selectAllRowsResult(
      (from, to) =>
        getAdminClient()
          .from('scores')
          .select('user_id, hole_number, strokes')
          .eq('game_id', id)
          .order('id')
          .range(from, to)
          .returns<{ user_id: string; hole_number: number; strokes: number | null }[]>(),
      'withdrawalNotes',
    ),
    getAdminClient()
      .from('game_players')
      .select('user_id, team_number, withdrawn_at, submitted_at')
      .eq('game_id', id)
      .returns<
        { user_id: string; team_number: number | null; withdrawn_at: string | null; submitted_at: string | null }[]
      >(),
  ]);
  const error = scores.error ?? players.error;
  if (error) console.error('[withdrawalNotes] read failed', error);
  return {
    scores: error
      ? null
      : (scores.data ?? []).map((s) => ({ userId: s.user_id, holeNumber: s.hole_number, gross: s.strokes })),
    config: readMixedRoundConfig(mode_config),
    players: (players.data ?? []).map((p) => ({
      userId: p.user_id,
      seat: p.team_number,
      withdrawn: p.withdrawn_at !== null,
      delivered: p.submitted_at !== null,
    })),
  };
}
