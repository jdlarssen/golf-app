'use server';

import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { getServerClient } from '@/lib/supabase/server';
import { getRoleContext, requireAdminOrCreator } from '@/lib/admin/auth';
import { getClientIp } from '@/lib/admin/rateLimit';
import {
  parseGuestProfile,
  createGuestPlayer,
  createGuestUser,
  guestTeeToUserGender,
  guestTeeToLevel,
  type GuestTee,
} from '@/lib/games/createGuestPlayer';
import { canUseGuestAgain } from '@/lib/games/myGuests';
import { rosterErrorHref } from '@/lib/games/rosterErrorCodes';
import { sendGuestResultCore } from '@/lib/games/sendGuestResult';
import { isRosterFull, organizerPlayerCap } from '@/lib/games/teamFormatLimits';
import { clampGenderToTee } from '@/lib/games/clampGenderToTee';
import { TEE_EMBED } from '@/lib/games/joinTeeGenders';
import { teeAvailabilityOf } from '@/lib/games/teeChoice';
import type { TeeBoxRatings } from '@/lib/games/teeRating';
import { inBundle, readFailed } from '@/lib/games/roundBundle';

/**
 * The guest from before that the form was filled in with (#3174), or `null` when a
 * new one is to be made: nobody was picked, or something was changed.
 */
async function guestAgain(organiserId: string, formData: FormData): Promise<string | null> {
  const id = formData.get('guest_id');
  if (typeof id !== 'string' || id === '') return null;
  const raw = { name: formData.get('guest_name'), hcp: formData.get('guest_hcp'), tee: formData.get('guest_tee') };
  return (await canUseGuestAgain(organiserId, id, raw)) ? id : null;
}

/**
 * «Legg til gjest» på roster-cockpitene (#1009): creator-flaten
 * `/games/[id]/spillere` og admin-flaten `/admin/games/[id]`. Skygge-brukeren
 * + roster-raden opprettes atomisk-eller-kompensert i `createGuestPlayer`
 * (service-role, kontrakt-beslutning 8) — invite-eligibility-guarden (0115)
 * står urørt for klient-side skriv.
 *
 * Ingen notify: gjesten har ingen innboks å se varselet i, og
 * plassholder-adressen skal aldri få mail.
 */
export async function addGuestToGame(
  gameId: string,
  formData: FormData,
): Promise<void> {
  const locale = await getLocale();
  const supabase = await getServerClient();
  const ctx = await requireAdminOrCreator(supabase, gameId);
  const detailPath = ctx.isAdmin
    ? `/admin/games/${gameId}`
    : `/games/${gameId}/spillere`;

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select(`id, status, game_mode, mode_config, is_round_card, source_game_id, tournament_id, ${TEE_EMBED}`)
    .eq('id', gameId)
    .maybeSingle<{
      id: string;
      status: string;
      game_mode: string;
      mode_config: { team_size?: number } | null;
      is_round_card: boolean;
      source_game_id: string | null;
      tournament_id: string | null;
      tee_boxes: TeeBoxRatings | null;
    }>();
  if (gameError) {
    console.error('[addGuestToGame] game read failed', { gameId, gameError });
    redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
  }
  if (!game) {
    redirect({ href: rosterErrorHref(detailPath, 'not_found'), locale });
  }

  if (game.status === 'active' || game.status === 'finished') {
    redirect({ href: rosterErrorHref(detailPath, 'game_locked'), locale });
  }
  // #3174: as in `addExistingPlayerToGameCore`.
  const bundled = await inBundle(supabase, gameId, game).catch(readFailed);
  if (bundled !== false) redirect({ href: `${detailPath}?error=${bundled ? 'cup_roster_locked' : 'db_players'}`, locale });

  // Gjester teller som vanlige spillere mot format-capene (kontrakt-beslutning
  // 2) — samme tak og samme aktiv-telling som addExistingPlayerToGame (#2059).
  const cap = organizerPlayerCap(game.game_mode, game.mode_config);
  if (cap !== null) {
    const { count, error: countError } = await supabase
      .from('game_players')
      .select('user_id', { count: 'exact', head: true })
      .eq('game_id', gameId)
      .is('withdrawn_at', null);
    if (countError) {
      console.error('[addGuestToGame] roster count failed', { gameId, countError });
      redirect({ href: rosterErrorHref(detailPath, 'db_players'), locale });
    }
    if (isRosterFull(cap, count ?? 0)) {
      redirect({ href: rosterErrorHref(detailPath, 'game_full'), locale });
    }
  }

  const parsed = parseGuestProfile({
    name: formData.get('guest_name'),
    hcp: formData.get('guest_hcp'),
    tee: formData.get('guest_tee'),
  });
  if (!parsed.ok) {
    redirect({ href: rosterErrorHref(detailPath, parsed.error), locale });
  }

  // #2437: clamp the category of the guest's seat to the game's tee — the same rule as
  // every other join path (#2209, `joinTeeGenders`), so a guest never stops
  // the start with a category the tee has no rating for. No tee = no clamp.
  // The guest keeps their own category for the next round (#3174).
  const seatTee = clampGenderToTee(
    parsed.profile.tee,
    teeAvailabilityOf(game.tee_boxes ?? null),
    // A guest has no gender (J stores none): the first-available set.
    null,
  );
  const created = await createGuestPlayer(
    gameId,
    parsed.profile,
    { createdBy: ctx.userId },
    { again: await guestAgain(ctx.userId, formData), seatTee },
  );
  if (!created.ok) {
    redirect({ href: rosterErrorHref(detailPath, created.error), locale });
  }

  expireGameCache(gameId);
  redirect({ href: `${detailPath}?status=guest_added`, locale });
}

export type WizardGuestResult =
  | {
      ok: true;
      player: {
        id: string;
        name: string;
        nickname: null;
        hcp_index: number;
        pending: false;
        gender: 'mens' | 'ladies' | null;
        level: 'junior' | 'normal';
        isGuest: true;
      };
      tee: GuestTee;
    }
  | { ok: false; error: string };

/**
 * «Legg til gjest» i opprett-veiviserens spillersteg (#1009). Spillet finnes
 * ikke ennå, så kun skygge-brukeren opprettes her; roster-raden skrives ved
 * publish (createGameInternal ruter gjeste-rader via service-role).
 *
 * Authz = samme gate som veiviseren selv (#427: enhver innlogget bruker kan
 * opprette eget spill). Forlates veiviseren etter dette kallet står
 * skygge-brukeren igjen uten spill — synlig med «Gjest»-chip i
 * admin-spillerlista og slettbar der (kontrakt-beslutning 5: ingen egen
 * oppryddings-mekanikk i v1).
 */
export async function createGuestForWizard(
  formData: FormData,
): Promise<WizardGuestResult> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'not_logged_in' };

  const parsed = parseGuestProfile({
    name: formData.get('guest_name'),
    hcp: formData.get('guest_hcp'),
    tee: formData.get('guest_tee'),
  });
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const again = await guestAgain(user.id, formData);
  const created = again
    ? ({ ok: true, userId: again } as const)
    : await createGuestUser(parsed.profile, { createdBy: user.id });
  if (!created.ok) return { ok: false, error: created.error };

  return {
    ok: true,
    player: {
      id: created.userId,
      name: parsed.profile.name,
      nickname: null,
      hcp_index: parsed.profile.hcpIndex,
      pending: false,
      gender: guestTeeToUserGender(parsed.profile.tee),
      level: guestTeeToLevel(parsed.profile.tee),
      isGuest: true,
    },
    tee: parsed.profile.tee,
  };
}

/**
 * «Send resultatet til gjesten» (#1009, kontrakt-beslutning 7): på et
 * AVSLUTTET spill flipper avsenderen skygge-brukerens e-post til gjestens
 * ekte adresse (claimGuestEmail — auth + public.users, kompensert), legger
 * en invitations-rad (best-effort, audit + venne-kobling ved innlogging) og
 * sender claim-mailen (best-effort — feiler den beholdes flippen, avsenderen
 * kan sende på nytt). Gjesten logger inn med vanlig OTP → verifyCode nuller
 * is_guest → kontoen med historikken er deres. Ingen rad-flytting.
 *
 * #3138: transport foran `sendGuestResultCore`, som appens rute
 * (`/api/games/[id]/guest-result`) også bruker. Arrangøren og admin sender
 * herfra; verten sender fra appen.
 */
export async function sendGuestResult(
  gameId: string,
  formData: FormData,
): Promise<void> {
  const locale = await getLocale();
  const supabase = await getServerClient();
  // Login only; who may send is the core's rule (`lib/games/guestClaimAccess.ts`).
  const ctx = await getRoleContext(supabase);
  // Claim-seksjonen bor på spillere-cockpiten for begge roller.
  const detailPath = `/games/${gameId}/spillere`;

  const guestUserId = String(formData.get('guest_user_id') ?? '').trim();
  const result = await sendGuestResultCore({
    gameId,
    actorUserId: ctx.userId,
    guestUserId,
    rawEmail: formData.get('guest_email'),
    ip: await getClientIp(),
  });
  if (!result.ok) {
    // The same place `requireAdminOrCreator` sent a stranger to.
    if (result.reason === 'forbidden') redirect({ href: '/', locale });
    const refused = rosterErrorHref(detailPath, result.reason);
    redirect({
      href: result.reason === 'guest_claim_not_maker' ? `${refused}&guest=${encodeURIComponent(guestUserId)}` : refused,
      locale,
    });
  }
  const sent = result;
  const email = encodeURIComponent(sent.sentTo);
  redirect({
    href:
      sent.mail === 'failed'
        ? `${rosterErrorHref(detailPath, 'guest_claim_mail_failed')}&email=${email}`
        : `${detailPath}?status=guest_claim_sent&email=${email}`,
    locale,
  });
}
