import { first } from '@/lib/url/searchParams';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { getServerClient } from '@/lib/supabase/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { Banner } from '@/components/ui/Banner';
import { Kicker } from '@/components/ui/Kicker';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { localizeGameName } from '@/lib/games/autoGameName';
import { bringGuestBlock } from '@/lib/games/bringGuest';
import { readMyBroughtGuest, type MyBroughtGuest } from '@/lib/games/broughtGuests';
import { releaseFormerGuests } from '@/lib/games/formerGuests';
import { guestsToBring } from '@/lib/games/myGuests';
import { TEE_EMBED } from '@/lib/games/joinTeeGenders';
import { isRosterLocked } from '@/lib/games/status';
import { clampGenderToTee, type TeeGenderAvailability } from '@/lib/games/clampGenderToTee';
import { teeAvailabilityOf, teeChoiceFromDb } from '@/lib/games/teeChoice';
import type { TeeBoxRatings } from '@/lib/games/teeRating';
import { formatHcpDisplay } from '@/lib/handicap/signFormat';
import type { AppLocale } from '@/i18n/routing';
import { bringGuest, removeBroughtGuest } from './actions';
import { BringGuestForm } from './BringGuestForm';

/**
 * «Ta med en gjest» (#2607, fase 2): a signed-up player brings one guest
 * without an account. Screens 2 and 3 of the drawing
 * (https://claude.ai/artifact/7oDymdJH3cRdkqGkReK9JV): the guest card, then
 * «Gjesten din» with the status and «Fjern gjesten».
 *
 * The same gate as the row on the game page (`bringGuestBlock`). Past the gate a
 * guest can still be taken out until the round starts, and an answer to «Fjern
 * gjesten» is shown for as long as the player can read the round (not when the
 * organiser has taken them out of one they no longer see). A closed signup gets
 * a sentence of its own, and so does a started round where the guest still
 * stands; anything else is a 404. The guest is read with the
 * service role: the guest's request is not the player's own row under RLS.
 */

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ status?: string | string[]; error?: string | string[] }>;

type GameRow = {
  id: string;
  name: string;
  status: string;
  created_by: string | null;
  game_mode: string;
  registration_mode: string;
  registration_type: string;
  signups_closed_at: string | null;
  signup_deadline: string | null;
  tournament_id: string | null;
  is_round_card: boolean;
  source_game_id: string | null;
  league_round_id: string | null;
  courses: { name: string } | null;
  tee_boxes: TeeBoxRatings | null;
};

/** The page's own `?error=` codes (from «Fjern gjesten»). */
const ERROR_CODES = ['not_your_guest', 'game_locked', 'db_error'] as const;

/**
 * What the page says when the gate is shut and there is nothing left to do on it:
 * the answer to «Fjern gjesten», or why the guest stands. `null` = a 404 (#3199).
 */
function shutMessage({
  started,
  signupClosed,
  hasGuest,
  removed,
  error,
}: {
  started: boolean;
  signupClosed: boolean;
  hasGuest: boolean;
  removed: boolean;
  error: (typeof ERROR_CODES)[number] | undefined;
}) {
  if (removed) return 'removed';
  if (started && (hasGuest || (error && error !== 'not_your_guest'))) return 'errors.game_locked';
  if (error) return 'errors.not_your_guest';
  return signupClosed ? 'errors.signup_closed' : null;
}

/**
 * #3174: the category the guest plays with in this round. The seat says it: the
 * organiser may have changed the tee or the category since the guest came. A
 * guest without a seat is waiting, and gets their own, clamped to the tee.
 */
async function guestTeeInRound(
  admin: ReturnType<typeof getAdminClient>,
  gameId: string,
  guest: MyBroughtGuest,
  avail: TeeGenderAvailability,
) {
  const { data: seat, error } = await admin
    .from('game_players')
    .select('tee_gender')
    .eq('game_id', gameId)
    .eq('user_id', guest.userId)
    .maybeSingle<{ tee_gender: string }>();
  if (error) throw error;
  return seat ? teeChoiceFromDb(seat.tee_gender) : clampGenderToTee(guest.tee, avail, null);
}

export default async function BringGuestPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const locale = (await getLocale()) as AppLocale;
  const t = await getTranslations('game.bringGuest');
  const tPlayers = await getTranslations('game.players');
  const tTeams = await getTranslations('wizard.sections.teams');

  const userId = await getProxyVerifiedUserId();
  if (!userId) redirect({ href: '/login', locale });

  const supabase = await getServerClient();
  // The user's client: RLS hides a game the player cannot see (#2445).
  const { data: game, error: gameError } = await supabase
    .from('games')
    .select(
      `id, name, status, created_by, game_mode, registration_mode, registration_type, signups_closed_at, signup_deadline, tournament_id, is_round_card, source_game_id, league_round_id, courses(name), ${TEE_EMBED}`,
    )
    .eq('id', id)
    .maybeSingle<GameRow>();
  if (gameError) throw gameError;
  if (!game) notFound();

  const admin = getAdminClient();
  const [seatRes, meRes, brought] = await Promise.all([
    admin
      .from('game_players')
      .select('withdrawn_at')
      .eq('game_id', id)
      .eq('user_id', userId)
      .maybeSingle<{ withdrawn_at: string | null }>(),
    admin.from('users').select('is_guest').eq('id', userId).maybeSingle<{ is_guest: boolean }>(),
    readMyBroughtGuest(admin, id, userId),
  ]);
  if (seatRes.error) throw seatRes.error;
  if (meRes.error) throw meRes.error;
  if (!brought.ok) throw new Error('[ta-med-gjest] brought guest read failed');

  const title = localizeGameName(game.name, game.courses?.name ?? null, locale);
  const topBar = (
    <TopBar backHref={`/games/${id}`} backLabel={t('backToGame')} kicker={title} kickerOneLine />
  );
  const guest = brought.guest;
  const errorCode = ERROR_CODES.find((code) => code === first(sp.error));
  const removed = !guest && first(sp.status) === 'removed';
  const block = bringGuestBlock(game, {
    userId,
    seat: seatRes.data,
    isGuest: meRes.data?.is_guest === true,
  });
  // Until the start a guest can always be taken out, whatever shut the gate.
  const started = isRosterLocked(game.status);
  if (block && (started || !guest)) {
    const message = shutMessage({
      started,
      signupClosed: block === 'signup_closed',
      hasGuest: guest !== null,
      removed,
      error: errorCode,
    });
    if (!message) notFound();
    return (
      <AppShell>
        {topBar}
        <Banner tone={removed ? 'success' : 'error'} testId="bring-guest-page-answer">
          {t(message)}
        </Banner>
      </AppShell>
    );
  }

  const isManual = game.registration_mode === 'manual_approval';
  const avail = teeAvailabilityOf(game.tee_boxes ?? null);
  const guestTee = guest && (await guestTeeInRound(admin, id, guest, avail));
  const [earlierGuests] = guest
    ? [null]
    : await Promise.all([guestsToBring(userId, id), releaseFormerGuests(id)]);

  const errorMessage = errorCode ? t(`errors.${errorCode}`) : null;
  const receipt = removed
    ? t('removed')
    : guest && first(sp.status) === 'added' && guest.name
      ? t(guest.status === 'approved' ? 'receiptIn' : 'receiptPending', { name: guest.name })
      : null;

  return (
    <div data-hides-bottom-nav>
      <AppShell showVersion={false}>
        {topBar}
        <h1 className="-mt-2.5 font-serif text-[26px] font-medium leading-[1.15] text-text">
          {guest ? t('yourGuestHeading') : t('heading')}
        </h1>
        {receipt && (
          <div className="mt-4">
            <Banner tone="success" testId="bring-guest-receipt">
              {receipt}
            </Banner>
          </div>
        )}
        {errorMessage && (
          <div className="mt-4">
            <Banner tone="error" testId="bring-guest-page-error">
              {errorMessage}
            </Banner>
          </div>
        )}
        <p className="mt-2.5 font-sans text-[13px] leading-[1.45] text-muted">
          {guest
            ? t(guest.status === 'approved' ? 'yourGuestIntroIn' : 'yourGuestIntroPending')
            : t('intro')}
        </p>
        {guest && (
          <Kicker as="h2" className="mt-[18px] mb-2">
            {t('guestLabel')}
          </Kicker>
        )}
        {guest ? (
          <GuestCard
            guest={guest}
            removeAction={removeBroughtGuest.bind(null, id)}
            labels={{
              chip: t(guest.status === 'approved' ? 'chipIn' : 'chipPending'),
              meta: t('guestMeta', {
                hcp: guest.hcpIndex == null ? '–' : formatHcpDisplay(guest.hcpIndex, locale),
                tee: tPlayers(
                  guestTee === 'D'
                    ? 'guestForm.teeLadies'
                    : guestTee === 'J'
                      ? 'guestForm.teeJuniors'
                      : 'guestForm.teeMens',
                ),
              }),
              remove: t('remove'),
              removePending: t('removePending'),
            }}
          />
        ) : (
          <>
            <BringGuestForm
              action={bringGuest.bind(null, id)}
              earlierGuests={earlierGuests}
              avail={avail}
              notRatedTitle={tTeams('categoryNotRated')}
            />
            {isManual && (
              <p className="mt-3.5 font-sans text-xs leading-[1.45] text-muted">{t('manualNote')}</p>
            )}
          </>
        )}
      </AppShell>
    </div>
  );
}

/** «HM» for Hilde Moen: the first letter of the first two words. */
function initialsOf(name: string | null): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

/** Screen 3: the guest with the status and «Fjern gjesten». */
function GuestCard({
  guest,
  removeAction,
  labels,
}: {
  guest: MyBroughtGuest;
  removeAction: (formData: FormData) => Promise<void>;
  labels: { chip: string; meta: string; remove: string; removePending: string };
}) {
  return (
    <div
      data-testid="bring-guest-card"
      className="-mx-1 flex flex-col gap-3 rounded-2xl border border-border bg-surface px-3.5 py-3"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-surface-2 font-sans text-xs font-semibold text-muted"
        >
          {initialsOf(guest.name)}
        </span>
        {/* The status goes under the name when the two do not fit side by side. */}
        <span className="flex min-w-0 grow flex-wrap items-center gap-x-3 gap-y-2">
          <span className="min-w-0 grow basis-28">
            <span className="block font-sans text-[15px] font-semibold text-text [overflow-wrap:anywhere]">
              {guest.name}
            </span>
            <span className="block font-sans text-xs text-muted tabular-nums">{labels.meta}</span>
          </span>
          <span
            data-testid="bring-guest-status"
            className={`inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 font-sans text-[11px] font-semibold ${
              guest.status === 'approved' ? 'bg-primary-soft text-success-text' : 'bg-warning-soft text-warning-text'
            }`}
          >
            {labels.chip}
          </span>
        </span>
      </div>
      <form action={removeAction}>
        <input type="hidden" name="requestId" value={guest.requestId} />
        <SubmitButton
          variant="secondary"
          size="chip"
          className="w-full"
          pendingLabel={labels.removePending}
          data-testid="bring-guest-remove"
        >
          {labels.remove}
        </SubmitButton>
      </form>
    </div>
  );
}
