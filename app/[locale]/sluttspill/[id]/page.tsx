import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { BallCard } from '@/components/knockout/BallCard';
import { KnockoutTree } from '@/components/knockout/KnockoutTree';
import { WIDE } from '@/components/knockout/wide';
import { ChevronRightIcon } from '@/components/icons';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { teeShotNames } from '@/lib/games/teeShotNames';
import { formatWeekdayAndDay, formatTeeOffClockLocale } from '@/lib/i18n/format';
import { isGlobalAdmin } from '@/lib/knockout/knockoutRoute';
import { knockoutList, type KnockoutListBall, type KnockoutListOptions } from '@/lib/knockout/listText';
import { readKnockout } from '@/lib/knockout/readKnockout';
import { readId } from '@/lib/knockout/roundPlan';
import { knockoutTree, waitsForOrganiser } from '@/lib/knockout/treeText';
import type { KnockoutView } from '@/lib/knockout/view';
import { spokenText, type MiniCupT } from '@/lib/leaderboard/miniCupText';
import { getServerClient } from '@/lib/supabase/server';

/**
 * A whole knockout for eight or sixteen (#3199): the reader's own match, the tree to the
 * final and the matches for places, as in the app. It only shows. The matches are decided
 * and round 2 is set up in the app, where the knockout was made.
 */
export default async function KnockoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { knockout, canManage, viewerId } = await visibleKnockout(id);
  const [t, tMatch, tCommon, locale] = await Promise.all([
    getTranslations('knockoutPage'),
    getTranslations('miniCup'),
    getTranslations('leaderboard.common'),
    getLocale() as Promise<AppLocale>,
  ]);

  const unknownPlayer = tCommon('unknownPlayer');
  const names = teeShotNames(
    Object.entries(knockout.players).map(([user_id, { name }]) => ({ user_id, users: { name, nickname: null } })),
    unknownPlayer,
  );
  const options: KnockoutListOptions = {
    // The shared texts pick their key at runtime, so next-intl's typed `t` is widened here.
    t: ((key, values) => tMatch(key as Parameters<typeof tMatch>[0], values)) as MiniCupT,
    nameOf: (userId) => names.get(userId) ?? unknownPlayer,
    viewerId,
    canManage,
    when: (teeOffAt, timeZone) => {
      const at = new Date(teeOffAt);
      return {
        day: formatWeekdayAndDay(at, locale, timeZone ?? undefined),
        clock: formatTeeOffClockLocale(at, locale, timeZone),
      };
    },
  };
  const list = knockoutList(knockout, options);
  const tree = knockoutTree(knockout, options);
  const wide = WIDE[knockout.size];
  const balls = (shown: KnockoutListBall[]) => (
    <div className={`grid items-start gap-x-6 ${tree ? wide.balls : ''}`}>
      {shown.map((ball) => (
        <BallCard key={ball.key} ball={ball} />
      ))}
    </div>
  );
  const undecided = tree?.undecided ?? [];
  const waiting = tree
    ? undecided.flatMap((ball) => ball.rows).length
    : list.rounds.flatMap(({ balls }) => balls.flatMap(({ rows }) => rows.filter(waitsForOrganiser))).length;

  return (
    <AppShell flush widthClassName={tree ? `max-w-md ${wide.page}` : undefined}>
      <div className="overflow-x-clip px-[16px] pt-8">
        <TopBar backHref="/" back="history" kicker={t('kicker')} />
        <h1 className="break-words font-serif text-[1.625rem]/[1.2] font-semibold text-text">{knockout.name}</h1>
        <div className={wide.top}>
          {[list.note, list.organiserGone].map((note) => (note ? <Note key={note}>{note}</Note> : null))}
          {list.top ? (
            <section
              data-testid="knockout-top"
              className="mt-3 rounded-[18px] border-[1.5px] border-primary bg-surface p-3.5"
            >
              <h2 className="font-serif text-lg/6 font-semibold text-text">{list.top.title}</h2>
              {list.top.sub ? (
                <p aria-label={spokenText(list.top.sub)} className="mt-0.5 text-[0.8125rem]/[1.385] tabular-nums text-muted">
                  {list.top.sub}
                </p>
              ) : null}
            </section>
          ) : null}
          {list.canSetUpRound2 ? <Note>{t('round2InApp')}</Note> : null}
          {waiting > 0 ? <Note>{t('decideInApp', { n: waiting })}</Note> : null}
        </div>
        {tree ? (
          <>
            {waiting > 0 ? <div data-testid="knockout-undecided">{balls(undecided)}</div> : null}
            {tree.corrected.map((line) => (
              <p key={line} className="mt-2.5 text-[0.8125rem]/[1.385] text-muted">
                {line}
              </p>
            ))}
            {/* The edge of the tree is 16 px, also with larger text. */}
            <div className="-mx-[16px]">
              <KnockoutTree
                label={t('treeLabel')}
                wide={wide}
                // Only what is drawn goes to the browser.
                columns={tree.columns.map(({ key, title, matches }) => ({
                  key,
                  title,
                  matches: matches.map(({ key, sides, note, result, label }) => ({ key, sides, note, result, label })),
                }))}
              />
            </div>
            <Heading>{tree.places.title}</Heading>
            {balls(tree.places.balls)}
            <details data-testid="knockout-placings" open={tree.placings.isOpen} className="group mt-[18px]">
              <summary
                className={`flex min-h-14 cursor-pointer list-none items-center gap-2.5 rounded-2xl border border-border bg-surface px-3 py-2 shadow-[0_1px_2px_rgba(26,46,31,0.04),0_2px_8px_rgba(26,46,31,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.3)] [&::-webkit-details-marker]:hidden ${wide.fold}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.9375rem]/[1.33] font-medium text-text">{tree.placings.title}</span>
                  <span className="block text-[0.8125rem]/[1.385] text-muted">{tree.placings.summary}</span>
                </span>
                <ChevronRightIcon className="shrink-0 rotate-90 text-muted group-open:-rotate-90" />
              </summary>
              {balls(tree.placings.balls)}
            </details>
          </>
        ) : (
          // A stopped knockout: no match leads to a final, so the rounds stand as a list.
          list.rounds.map((round) => (
            <div key={round.round}>
              <Heading>{round.title}</Heading>
              {balls(round.balls)}
            </div>
          ))
        )}
      </div>
    </AppShell>
  );
}

/**
 * The knockout, for the players in it, the one who made it and a global admin. Everybody
 * else gets the page for something that does not exist. `can_view_knockout` (0289) is asked
 * with the reader's own login, as `GET /api/sluttspill/[id]` does for the app.
 */
async function visibleKnockout(param: string): Promise<{ knockout: KnockoutView; canManage: boolean; viewerId: string }> {
  const id = readId(param);
  if (!id) notFound();
  const viewerId = await getProxyVerifiedUserId();
  if (!viewerId) notFound();
  const supabase = await getServerClient();
  const { data: canView, error } = await supabase.rpc('can_view_knockout', { p_knockout_id: id });
  if (error) throw new Error(`can_view_knockout: ${error.message}`);
  const knockout = canView === true ? await readKnockout(id) : null;
  if (!knockout) notFound();
  return { knockout, viewerId, canManage: knockout.createdBy === viewerId || (await isGlobalAdmin(viewerId)) };
}

function Heading({ children }: { children: ReactNode }) {
  return <h2 className="-mb-1.5 mt-7 font-serif text-lg/6 font-semibold text-text">{children}</h2>;
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 rounded-2xl border border-border bg-surface p-3 text-sm text-text">{children}</p>
  );
}
