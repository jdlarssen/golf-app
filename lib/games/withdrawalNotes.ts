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
import { buildModeResultFromData, type GamePlayerRow } from '@/lib/scoring/buildModeResultFromData';
import type { GameModeConfig } from '@/lib/scoring/modes/types';
import { getAdminClient } from '@/lib/supabase/admin';
import { COURSE_HOLES_SELECT, SCORES_SELECT, type CourseHoleRow, type ScoreRow } from '@/lib/supabase/queryFragments';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';
import { isFourSeat } from './fourSeats';
import { readMixedRoundConfig } from './mixedRound';

/** The columns the round is scored from. */
export interface MixedRoundGame {
  id: string;
  mode_config: unknown;
  course_id: string;
  hole_from: number;
  hole_to: number;
}

export interface WithdrawalNotes {
  /** The page for one player: what happens, and the holes they lack a score on. */
  dialog: (player: PlayerLeaving) => { text: string; missing: string | null };
  /** A list where any of `players` can be withdrawn, and the round goes on. */
  playing: (players: readonly PlayerLeaving[]) => PlayerListNotes;
  /** The same when the round ends with it. The page is written before anybody is ticked. */
  ending: (players: readonly PlayerLeaving[]) => PlayerListNotes;
  /** Only the holes, where nobody can be withdrawn. */
  missing: (players: readonly PlayerLeaving[]) => string[];
  /**
   * What the holes without enough scores cost when the round is finished.
   * `mayWithdraw`: who can be ticked as withdrawn on the same page.
   */
  openHoles: (nameOf: (userId: string) => string, mayWithdraw?: readonly string[]) => string[];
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
export async function withdrawalNotes(game: MixedRoundGame): Promise<WithdrawalNotes> {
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
    openHoles: (nameOf, mayWithdraw) =>
      scores === null ? [t('withdraw.scoresFirst')] : openHoleNotes(round, nameOf, t, { mayWithdraw }),
  };
}

async function mixedRoundT(): Promise<MixedRoundT> {
  const next = await getTranslations('mixedRound');
  return (key, values) => next(key as Parameters<typeof next>[0], values);
}

async function readRound(game: MixedRoundGame): Promise<RoundToLeave> {
  const client = getAdminClient();
  const [scores, players, holes] = await Promise.all([
    selectAllRowsResult(
      (from, to) =>
        client
          .from('scores')
          .select(SCORES_SELECT)
          .eq('game_id', game.id)
          .order('id')
          .range(from, to)
          .returns<ScoreRow[]>(),
      'withdrawalNotes',
    ),
    client
      .from('game_players')
      .select(
        'user_id, team_number, flight_number, course_handicap, raw_course_handicap, tee_gender, withdrawn_at, submitted_at, users!game_players_user_id_fkey(name, nickname)',
      )
      .eq('game_id', game.id)
      .returns<(GamePlayerRow & { submitted_at: string | null })[]>(),
    client
      .from('course_holes')
      .select(COURSE_HOLES_SELECT)
      .eq('course_id', game.course_id)
      .order('hole_number', { ascending: true })
      .returns<CourseHoleRow[]>(),
  ]);
  const error = scores.error ?? players.error ?? holes.error;
  if (error) console.error('[withdrawalNotes] read failed', error);
  const rows = players.data ?? [];

  const score = (withdrawnUserIds: readonly string[]) => {
    const result = buildModeResultFromData(
      { ...game, game_mode: 'mixed_round', mode_config: game.mode_config as GameModeConfig, source_game_id: null },
      rows.map((p) => ({
        ...p,
        withdrawn_at: withdrawnUserIds.includes(p.user_id) ? (p.withdrawn_at ?? new Date().toISOString()) : null,
      })),
      holes.data ?? [],
      scores.data ?? [],
    );
    return result?.kind === 'mixed_round' ? result : null;
  };
  const isRead = !error && score([]) !== null;
  return {
    scores: isRead
      ? (scores.data ?? []).map((s) => ({ userId: s.user_id, holeNumber: s.hole_number, gross: s.strokes }))
      : null,
    config: readMixedRoundConfig(game.mode_config),
    players: rows.map((p) => ({
      userId: p.user_id,
      seat: p.team_number,
      withdrawn: p.withdrawn_at !== null,
      delivered: p.submitted_at !== null,
    })),
    score: isRead ? (withdrawnUserIds) => score(withdrawnUserIds)! : null,
  };
}
