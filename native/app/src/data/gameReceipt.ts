// native/app/src/data/gameReceipt.ts
// #3097 PR 6: det kvitteringen etter «Publiser» (`GameReady`) leser, de samme
// tre spørringene som nettets `app/[locale]/games/[id]/klar/page.tsx`:
//
//   1. runden, med feltene delingslenka avhenger av (`isPubliclyViewable`),
//   2. rosteret, til «hvem fikk invitasjonen» (`receiptInvitees`),
//   3. e-postinvitasjonene uten konto ennå (`accepted_at` tom). RLS viser
//      arrangøren de hen sendte («invitations creator game-invite select»).
//
// Alt går under vanlig RLS som spilleren. En feil på tellingen tar bort
// e-postdelen i stedet for å si 0, som på nettet.
import type { ReceiptRosterPlayer } from '../../../../lib/games/publishReceipt';
import type { GameStatus } from '../../../../lib/games/status';
import { supabase } from '../supabase';

export interface GameReceipt {
  gameId: string;
  name: string;
  status: GameStatus;
  gameMode: string;
  modeConfig: unknown;
  scheduledTeeOffAt: string | null;
  createdBy: string | null;
  shortId: string;
  registrationMode: 'invite_only' | 'manual_approval' | 'open';
  signupsClosedAt: string | null;
  signupDeadline: string | null;
  courseName: string | null;
  teeName: string | null;
  players: ReceiptRosterPlayer[];
  emailInvites: number;
}

export type GameReceiptResult =
  | { ok: true; receipt: GameReceipt }
  | { ok: false; reason: 'not_found' | 'load_failed' };

type ReceiptGameRow = {
  id: string;
  name: string;
  status: GameStatus;
  game_mode: string;
  mode_config: unknown;
  scheduled_tee_off_at: string | null;
  created_by: string | null;
  short_id: string;
  registration_mode: GameReceipt['registrationMode'];
  signups_closed_at: string | null;
  signup_deadline: string | null;
  courses: { name: string } | null;
  tee_boxes: { name: string } | null;
};

const GAME_COLUMNS =
  'id, name, status, game_mode, mode_config, scheduled_tee_off_at, created_by, short_id, registration_mode, signups_closed_at, signup_deadline, courses(name), tee_boxes(name)';
const PLAYER_COLUMNS = 'user_id, withdrawn_at, users!game_players_user_id_fkey(name, nickname, is_guest)';

export async function fetchGameReceipt(gameId: string): Promise<GameReceiptResult> {
  try {
    const [gameRes, playersRes, emailRes] = await Promise.all([
      supabase.from('games').select(GAME_COLUMNS).eq('id', gameId).maybeSingle<ReceiptGameRow>(),
      supabase.from('game_players').select(PLAYER_COLUMNS).eq('game_id', gameId).returns<ReceiptRosterPlayer[]>(),
      supabase
        .from('invitations')
        .select('id', { count: 'exact', head: true })
        .eq('game_id', gameId)
        .is('accepted_at', null),
    ]);
    if (gameRes.error || playersRes.error) {
      console.error('[fetchGameReceipt]', gameId, gameRes.error?.message ?? playersRes.error?.message);
      return { ok: false, reason: 'load_failed' };
    }
    const row = gameRes.data;
    if (!row) return { ok: false, reason: 'not_found' };
    if (emailRes.error) console.error('[fetchGameReceipt] invitations count failed', gameId, emailRes.error.message);
    return {
      ok: true,
      receipt: {
        gameId: row.id,
        name: row.name,
        status: row.status,
        gameMode: row.game_mode,
        modeConfig: row.mode_config,
        scheduledTeeOffAt: row.scheduled_tee_off_at,
        createdBy: row.created_by,
        shortId: row.short_id,
        registrationMode: row.registration_mode,
        signupsClosedAt: row.signups_closed_at,
        signupDeadline: row.signup_deadline,
        courseName: row.courses?.name ?? null,
        teeName: row.tee_boxes?.name ?? null,
        players: playersRes.data ?? [],
        emailInvites: emailRes.error ? 0 : (emailRes.count ?? 0),
      },
    };
  } catch (err) {
    console.error('[fetchGameReceipt]', gameId, err);
    return { ok: false, reason: 'load_failed' };
  }
}
