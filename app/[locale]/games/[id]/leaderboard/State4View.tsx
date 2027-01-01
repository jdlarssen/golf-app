'use client';

import { SmartLink } from '@/components/ui/SmartLink';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { teamDisplayName, type TeamNames } from '@/lib/games/teamNames';
import { ChevronRightIcon, Laurel, PinFlagSm, ReplayIcon } from '@/components/icons';
import { Medallion } from '@/components/ui/Medallion';
import {
  LeaderboardBackLink,
  LeaderboardBackLinkSpacer,
} from '@/components/ui/LeaderboardBackLink';
import { formatRevealName } from '@/lib/names/formatRevealName';
import {
  type LeaderboardMode,
  type TeamLine,
} from '@/lib/leaderboard';
import { showHolesColumn, teamHolesPlayed } from '@/lib/leaderboard/holesColumn';
import { bestBallLineVsPar, formatTeamVsPar, teamHeadline, teamHeadlineGap } from '@/lib/leaderboard/vsPar';
import {
  drilldownHref,
  modeToggleHref,
  type LeaderboardNavContext,
} from '@/lib/leaderboard/navContext';
import { LeaderboardShell } from './LeaderboardChrome';
import { ConfettiBurst } from './ConfettiBurst';
import { formatVsPar } from '@/lib/scoring/scoreTone';
import { osloDateKey } from '@/lib/format/osloCalendar';

const STORAGE_PREFIX = 'torny-leaderboard-confetti-seen-';

type Props = {
  gameId: string;
  /** Tournament name — shown as the header kicker. */
  gameName: string;
  /** All teams pre-sorted by rank ascending. */
  teams: TeamLine[];
  mode: LeaderboardMode;
  /** Sum of par across all played holes (typically 72). Used for "Mot par". */
  coursePar: number;
  /**
   * #2625: the game's ranking rule (`bestBallBoardInput`). A net-to-par game
   * leads with the team's to par (what `teams` is ranked on) and the gap is in
   * to par; any other game leads with the sum, as before.
   */
  ranking?: 'net_to_par';
  /** Game-wide holes played — drives the «Etter X hull» subtitle (#638). */
  holesPlayed: number;
  /** Where the back-arrow should point. Defaults to home ("/"). */
  backHref?: string;
  /**
   * Back-navigation context carried onward by the Netto/Brutto-toggle and the
   * team drilldown links, so the next screen's back-arrow still points at the
   * entry-point the viewer came from (#1517).
   */
  navContext?: LeaderboardNavContext;
  /**
   * When true, omits the outer `<Shell>` wrapper and `<Header>` (back-arrow +
   * kicker). The caller is responsible for providing surrounding page chrome.
   * Used when this view renders inside `LeaderboardTabs` — the tab parent owns
   * the shared `AppShell + TopBar`. The confetti replay control moves inline
   * above the leader card in this mode.
   */
  chromeless?: boolean;
  /**
   * True on the public spectate/embed surfaces (#1373). Everything that links
   * into `/games/*` is a dead end there — an anonymous viewer gets bounced to
   * /login — so the drilldown links, the drill hint and the CSV export are
   * dropped, and the Netto/Brutto-toggle reloads `backHref` instead.
   */
  publicView?: boolean;
  /** Hale-seksjon rendret inni shell-en, etter hovedinnholdet (#386). */
  footerSlot?: ReactNode;
  /** #2479: the teams' names (games.team_names); a team without one is «Lag N». */
  teamNames?: TeamNames;
};

/**
 * State #4 — the leaderboard reveal. Shown when `game.status === 'finished'`.
 *
 * Three coordinated visual moves per quick-win-5 spec:
 *   1. Champagne-tiered hierarchy — leader gets a hero card, others get
 *      slimmer rows.
 *   2. One-shot confetti burst from the top of the leader card, controllable
 *      via the header's replay icon-button.
 *   3. Staggered fade-up entry for each team card.
 *
 * The whole view is a client component because the replay button and confetti
 * share state — bumping `replayKey` re-mounts the burst (`<ConfettiBurst
 * key={replayKey}>`), which restarts the CSS animations cleanly. Data is
 * fetched by the server page and passed in as plain props.
 */
export function State4View({
  gameId,
  gameName,
  teams,
  mode,
  coursePar,
  ranking,
  holesPlayed,
  backHref = '/',
  navContext,
  chromeless = false,
  publicView = false,
  footerSlot,
  teamNames,
}: Props) {
  const tc = useTranslations('leaderboard.common');
  const ts = useTranslations('leaderboard.state4');
  const [replayKey, setReplayKey] = useState(0);

  // Auto-fire confetti on first visit per browser session. Re-fires happen
  // through the Replay pill which bumps `replayKey` directly. Wrapped in
  // try/catch since sessionStorage can throw in private-browsing or when
  // the user has site-data disabled.
  //
  // The setState-in-effect lint warning is correct in general (it can cascade
  // renders) but here we genuinely need to read sessionStorage post-mount —
  // it isn't available during SSR — and the resulting state flip is the
  // one-shot "okay, fire the confetti" toggle. Disable inline.
  useEffect(() => {
    const key = `${STORAGE_PREFIX}${gameId}`;
    try {
      if (window.sessionStorage.getItem(key) === '1') return;
      window.sessionStorage.setItem(key, '1');
    } catch {
      // Fall through — fire confetti anyway when storage is unavailable;
      // worst case the user sees it again on next mount.
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReplayKey(1);
  }, [gameId]);

  const onReplay = () => setReplayKey((k) => k + 1);

  if (teams.length === 0) {
    return (
      <LeaderboardShell chromeless={chromeless} footerSlot={footerSlot}>
        {!chromeless && (
          <Header gameName={gameName} onReplay={null} backHref={backHref} t={tc} />
        )}
        <p className="mt-12 text-center text-sm text-muted">{tc('noTeams')}</p>
      </LeaderboardShell>
    );
  }

  const leader = teams[0]!;
  const rest = teams.slice(1);
  // #1982: `total` summerer bare hullene laget har en sum for, og manglende hull
  // teller 0 i rangeringen. Hulltallet står derfor på hvert lag når lagene er
  // uenige. Samme regel som podiene og appens Hull-kolonne (#1892); tavla vises
  // bare på ferdige spill.
  const showHoles = showHolesColumn('finished', teams.map(teamHolesPlayed));
  const modeLabel = mode === 'netto' ? tc('netto') : tc('brutto');
  const subtitleParts = [
    ts('subtitle', { holes: holesPlayed, mode: modeLabel }),
  ];

  return (
    <LeaderboardShell chromeless={chromeless} footerSlot={footerSlot}>
      {!chromeless && (
        <Header gameName={gameName} onReplay={onReplay} backHref={backHref} t={tc} />
      )}

      {chromeless && (
        // Tab-mode replay control — sits where the Header's pill would be,
        // but inline above the title since the outer TopBar owns the back
        // chrome.
        <div className="flex justify-end px-4 pt-1">
          <ReplayButton onClick={onReplay} t={tc} />
        </div>
      )}

      <div className="px-6 pt-1.5 pb-3.5 text-center">
        <h1 className="font-serif text-[28px] font-medium leading-[1.1] tracking-[-0.02em] text-text">
          {ts('heading')}
        </h1>
        <p className="mt-1 text-[11.5px] tabular-nums text-muted">
          {subtitleParts.join('')}
        </p>
      </div>

      <ModeChip
        gameId={gameId}
        mode={mode}
        navContext={navContext}
        publicView={publicView}
        backHref={backHref}
        t={tc}
      />

      <div className="relative px-3.5 pt-3">
        {replayKey > 0 && <ConfettiBurst key={replayKey} />}
        <LeaderCard
          gameId={gameId}
          mode={mode}
          navContext={navContext}
          publicView={publicView}
          line={leader}
          coursePar={coursePar}
          ranking={ranking}
          teamNames={teamNames}
          showHoles={showHoles}
          t={tc}
          ts={ts}
        />
      </div>

      <ul className="flex flex-col gap-2 px-3.5 pt-1.5 pb-3.5">
        {rest.map((line, i) => (
          <TeamRow
            key={line.teamNumber}
            gameId={gameId}
            mode={mode}
            navContext={navContext}
            publicView={publicView}
            line={line}
            leader={leader}
            coursePar={coursePar}
            ranking={ranking}
            teamNames={teamNames}
            showHoles={showHoles}
            staggerIndex={i}
            t={tc}
            ts={ts}
          />
        ))}
      </ul>

      {/* Drill-hinten og CSV-knappen peker begge inn i /games/* — skjult på de
          offentlige flatene, der de bare ville sendt en tilskuer til /login. */}
      {!publicView && (
        <>
          <p className="px-6 pt-1 pb-3 text-center font-serif text-[11px] italic text-muted">
            {tc('hullForHullDrillHint')}
          </p>

          <ExportLink gameId={gameId} t={tc} />
        </>
      )}
    </LeaderboardShell>
  );
}

/**
 * Last-ned-CSV-knapp for ferdigspilte spill. Standard `<a>` med `download`-
 * attribut — nettleseren laster ned filen direkte fra server-routen i stedet
 * for å navigere bort. ASCII-safe filnavn (`torny-{id}-{YYYY-MM-DD}.csv`)
 * matcher det server-routen returnerer i `Content-Disposition`.
 *
 * Sekundærknapp-stil (border + transparent fyll) i samme språk som
 * `Button variant="secondary"`, men ikke `LinkButton` siden vi trenger
 * en rå `<a>` med `download` for at nettleseren skal trigge nedlasting.
 */
function ExportLink({ gameId, t }: { gameId: string; t: ReturnType<typeof useTranslations<'leaderboard.common'>> }) {
  const today = osloDateKey(new Date());
  return (
    <div className="flex justify-center px-6 pb-5">
      <a
        href={`/games/${gameId}/leaderboard/export`}
        download={`torny-${gameId}-${today}.csv`}
        className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-border bg-transparent px-[18px] py-2.5 text-sm font-medium text-text transition-[background-color,transform,opacity] duration-100 hover:bg-primary-soft"
      >
        {t('downloadCsv')}
      </a>
    </div>
  );
}

function Header({
  gameName,
  onReplay,
  backHref,
  t,
}: {
  gameName: string;
  onReplay: (() => void) | null;
  backHref: string;
  t: ReturnType<typeof useTranslations<'leaderboard.common'>>;
}) {
  return (
    <header className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
      <LeaderboardBackLink href={backHref} label={t('backAriaLabel')} />
      <span className="flex-1 truncate text-center text-xs font-semibold text-muted">
        {gameName}
      </span>
      {onReplay ? (
        <ReplayButton onClick={onReplay} t={t} />
      ) : (
        <LeaderboardBackLinkSpacer />
      )}
    </header>
  );
}

/**
 * Icon-only replay control for the confetti burst. ≥44px tap-target per
 * iOS HIG; the visible icon sits in a 24px optical centre with hairline
 * border and surface-soft fill so it reads as a discreet glyph rather than
 * a CTA. `text-muted` resting tint shifts to `text-accent` on hover/focus
 * so the gesture feels rewarded.
 *
 * Lives next to back-link in non-chromeless headers, and standalone top-
 * right above the title in chromeless (tabs) mode.
 *
 * The `confetti-replay-button` class hooks into `globals.css` so the button
 * is hidden (visibility:hidden — preserves the 44px layout slot) when the OS
 * has `prefers-reduced-motion: reduce` enabled. Without that, tapping the
 * button would be a dead-tap since `.confetti-piece { display: none }` already
 * suppresses the actual confetti for that preference.
 */
function ReplayButton({ onClick, t }: { onClick: () => void; t: ReturnType<typeof useTranslations<'leaderboard.common'>> }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t('replayAriaLabel')}
      title={t('replayAriaLabel')}
      className="confetti-replay-button group inline-flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors hover:bg-primary-soft hover:text-accent active:scale-95"
    >
      <ReplayIcon size={20} />
    </button>
  );
}

function ModeChip({
  gameId,
  mode,
  navContext,
  publicView,
  backHref,
  t,
}: {
  gameId: string;
  mode: LeaderboardMode;
  navContext?: LeaderboardNavContext;
  publicView: boolean;
  backHref: string;
  t: ReturnType<typeof useTranslations<'leaderboard.common'>>;
}) {
  // Tab-style toggle (both modes visible at once, current is highlighted) —
  // matches the state #3.5 ModeToggle pattern, so the brutto/netto affordance
  // reads the same whether the round is mid-flight or fully revealed.
  // Sized down vs. state #3.5 (28px vs 36px min-height, 12px label vs
  // 14px tracking-tight) so it sits unobtrusively under the celebratory
  // subtitle without competing with the leader-card hero.
  return (
    <div className="flex justify-center pb-2">
      {/* Links, not tabs: each one navigates to a URL, so the current one is
          marked with aria-current instead of a tab role. */}
      <div
        role="group"
        aria-label={t('modeToggleAriaLabel')}
        className="inline-flex rounded-full border border-border bg-surface p-0.5"
      >
        {(['netto', 'brutto'] as const).map((m) => {
          const active = mode === m;
          return (
            <SmartLink
              key={m}
              aria-current={active ? 'page' : undefined}
              // `replace` so flipping between netto and brutto swaps the URL
              // instead of stacking history entries — otherwise a gesture-back
              // has to walk through every toggle state before it leaves the
              // leaderboard (#1517).
              replace
              href={modeToggleHref({
                gameId,
                mode: m,
                context: navContext,
                publicView,
                publicHref: backHref,
              })}
              className={`tap-extend min-h-[28px] inline-flex items-center rounded-full px-3 py-0.5 text-xs font-semibold transition-colors [--tap-extend:-8px_0] ${
                active
                  ? 'bg-primary-soft text-text'
                  : 'text-muted hover:text-text'
              }`}
            >
              {m === 'netto' ? t('netto') : t('brutto')}
            </SmartLink>
          );
        })}
      </div>
    </div>
  );
}

function LeaderCard({
  gameId,
  mode,
  navContext,
  publicView,
  line,
  coursePar,
  ranking,
  teamNames,
  showHoles,
  t,
  ts,
}: {
  gameId: string;
  mode: LeaderboardMode;
  navContext?: LeaderboardNavContext;
  publicView: boolean;
  line: TeamLine;
  coursePar: number;
  ranking?: 'net_to_par';
  /** #2479: the teams' names; a team without one is «Lag N». */
  teamNames?: TeamNames;
  /** Lagene har spilt ulikt antall hull (#1982) — regnet ut én gang i State4View. */
  showHoles: boolean;
  t: ReturnType<typeof useTranslations<'leaderboard.common'>>;
  ts: ReturnType<typeof useTranslations<'leaderboard.state4'>>;
}) {
  // #2217: over the holes the team played — a team missing 17–18 is not −6.
  // #2625: a net-to-par game's own to par, the number it ranks on.
  const vsPar = bestBallLineVsPar(line, coursePar, ranking);
  const toParFirst = teamHeadline(ranking, line).unit === 'toPar';
  const playersLine = line.players
    .map((p) => formatRevealName(p.name, p.nickname))
    .join(' · ');
  // Delt ledelse (#1372): hero-kortet skal si «Delt 1. plass», ikke
  // «Vinnerlaget · 1. plass» — det like-rangerte laget rendres som rad under.
  const isTied = line.tiedWith.length > 0;
  // #1373: full-cover drilldown-lenke kun for innloggede — den peker på
  // /games/*, som en tilskuer uten konto ikke slipper inn på.
  const href = publicView
    ? null
    : drilldownHref({
        gameId,
        team: line.teamNumber,
        mode,
        context: navContext,
      });
  const modeLabel = mode === 'netto' ? t('netto') : t('brutto');
  const totalCell = (align: string) => (
    <div className={align}>
      <span className="block text-xs font-semibold text-muted">
        {ts('totalLabel', { mode: modeLabel })}
      </span>
      <span
        className="score-num mt-0.5 block text-[34px] leading-none tracking-[-0.02em] text-text"
        data-testid="bb-team-total"
      >
        {line.total}
      </span>
    </div>
  );
  const vsParCell = (align: string) => (
    <div className={align}>
      <span className="block text-xs font-semibold text-muted">
        {ts('vsParLabel')}
      </span>
      <span
        data-testid="bb-team-vs-par"
        className={`score-num mt-0.5 block text-[34px] leading-none tracking-[-0.02em] ${
          vsPar !== null && vsPar < 0 ? 'text-score-under-fg' : 'text-text'
        }`}
      >
        {formatTeamVsPar(ranking, vsPar)}
      </span>
    </div>
  );

  return (
    // Two-layer structure: outer wrapper owns the entry animation (reveal-up),
    // inner wrapper owns the chrome + shimmer (leader-card + leader-shimmer).
    // Both classes set the `animation` shorthand; the CSS cascade lets the
    // later-declared rule win, so stacking them on a single element silently
    // dropped one of the two animations and left the card at the reveal-up
    // baseline (opacity: 0). Splitting them onto separate elements lets each
    // animation own its own property.
    <div
      className="reveal-up mb-3"
      style={{ animationDelay: '60ms' }}
      data-testid="bb-team"
      data-team={line.teamNumber}
      data-rank={line.rank}
    >
      <div className="leader-card leader-shimmer relative rounded-[18px] px-[22px] pt-[22px] pb-5">
        {/* Decorative laurels flanking the rank. opacity-55 per spec. */}
        <div className="pointer-events-none absolute left-3.5 top-[18px] text-accent opacity-55">
          <Laurel height={68} />
        </div>
        <div
          className="pointer-events-none absolute right-3.5 top-[18px] text-accent opacity-55"
          style={{ transform: 'scaleX(-1)' }}
        >
          <Laurel height={68} />
        </div>

        <div className="relative flex flex-col items-center">
          <span className="text-xs font-semibold text-accent-text">
            {isTied
              ? t('tiedRank', { rank: line.rank })
              : ts('winnerBadge', { rank: line.rank })}
          </span>
          <span
            className="score-num my-1 text-[64px] leading-none tracking-[-0.04em] text-accent-text"
            style={{ textShadow: '0 1px 0 rgba(184,148,70,0.3)' }}
          >
            {line.rank}
          </span>
          <div className="mt-1 flex items-center gap-2">
            <PinFlagSm size={14} />
            <h2
              className="m-0 min-w-0 truncate font-serif text-[26px] font-medium tracking-[-0.015em] text-text"
              title={teamDisplayName(teamNames, line.teamNumber, (n) => t('teamLabel', { number: n }))}
            >
              {teamDisplayName(teamNames, line.teamNumber, (n) => t('teamLabel', { number: n }))}
            </h2>
            <PinFlagSm size={14} />
          </div>
          {/* Winner signature — italic Fraunces 17px under the team name, like
           * a handwritten attribution at the bottom of a member-book page.
           * Sits above the score divider so it reads as part of the win, not
           * as metadata. */}
          <p className="mt-2.5 max-w-[260px] text-center font-serif text-[17px] font-medium italic tracking-[-0.005em] text-text">
            {playersLine}
          </p>
          {showHoles && (
            <p data-testid="row-holes" className="mt-1 text-[12px] tabular-nums text-muted">
              {t('holesPlayedCount', { count: teamHolesPlayed(line) })}
            </p>
          )}
        </div>

        <div
          className="mt-[18px] flex items-end justify-between pt-3.5"
          style={{ borderTop: '1px solid rgba(201,169,97,0.4)' }}
        >
          {/* #2625: a net-to-par game leads with «Mot par» on the left, first in
              the DOM too, so a screen reader reads it first. */}
          {toParFirst ? (
            <>
              {vsParCell('text-left')}
              {totalCell('text-right')}
            </>
          ) : (
            <>
              {totalCell('text-left')}
              {vsParCell('text-right')}
            </>
          )}
        </div>

        {href && (
          <SmartLink
            href={href}
            aria-label={ts('drillAriaLabel', { number: line.teamNumber })}
            className="absolute inset-0 rounded-[18px]"
          />
        )}
      </div>
    </div>
  );
}

function TeamRow({
  gameId,
  mode,
  navContext,
  publicView,
  line,
  leader,
  coursePar,
  ranking,
  teamNames,
  showHoles,
  staggerIndex,
  t,
  ts,
}: {
  gameId: string;
  mode: LeaderboardMode;
  navContext?: LeaderboardNavContext;
  publicView: boolean;
  line: TeamLine;
  leader: TeamLine;
  coursePar: number;
  ranking?: 'net_to_par';
  /** #2479: the teams' names; a team without one is «Lag N». */
  teamNames?: TeamNames;
  /** Lagene har spilt ulikt antall hull (#1982) — regnet ut én gang i State4View. */
  showHoles: boolean;
  staggerIndex: number;
  t: ReturnType<typeof useTranslations<'leaderboard.common'>>;
  ts: ReturnType<typeof useTranslations<'leaderboard.state4'>>;
}) {
  // #2625: the row leads with what the game ranks on, and the gap is in it.
  const vsPar = bestBallLineVsPar(line, coursePar, ranking);
  const headline = teamHeadline(ranking, { total: line.total, toPar: vsPar });
  const toParFirst = headline.unit === 'toPar';
  const gap = teamHeadlineGap(ranking, line, leader);
  // Player rendering uses formatRevealName so the leaderboard reveal also
  // surfaces nicknames in their dramatic "First «Nick» Last" form — both
  // for live-mode finished games and reveal-mode finished games.
  // The dot stays with the name before it when the names wrap.
  const firstNames = line.players
    .map((p) => formatRevealName(p.name, p.nickname))
    .join('\u00a0· ');
  const isTied = line.tiedWith.length > 0;
  const behind = gap !== null && gap > 0;
  // #1373: samme regel som hero-kortet — raden er bare klikkbar for innloggede.
  const href = publicView
    ? null
    : drilldownHref({
        gameId,
        team: line.teamNumber,
        mode,
        context: navContext,
      });

  const rowClassName = `reveal-up flex items-center gap-3.5 rounded-[14px] border border-border bg-surface px-4 py-3.5 shadow-[0_1px_2px_rgba(26,46,31,0.04),0_2px_6px_rgba(26,46,31,0.03)]${
    href ? ' active:scale-[0.99]' : ''
  }`;
  const rowStyle = { animationDelay: `${140 + staggerIndex * 80}ms` };

  const rowContent = (
    <>
      {line.rank === 1 || line.rank === 2 || line.rank === 3 ? (
        // En rank-1-RAD finnes bare når laget deler ledelsen med hero-kortet
        // (#1372) — da skal den ha gull-medaljong, ikke linen-disc.
        <span className="shrink-0">
          <Medallion place={line.rank} size={36} />
        </span>
      ) : (
        /* Match the 36px medallion's visual weight so rows 4+ keep the same
         * rhythm — a quiet linen disc with a hairline ring stands in where
         * the metallic gradient sits on the podium rows. */
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border bg-surface font-serif text-[18px] font-medium text-muted">
          {line.rank}
        </span>
      )}
      <div className="min-w-0 flex-1">
        {/* The score goes under the names where the longest name has no room beside it. */}
        <div className="flex flex-wrap items-center gap-x-3.5">
          <div className="min-w-0 grow basis-[min-content]">
            <p className="break-words font-serif text-[17px] font-medium tracking-[-0.005em] text-text">
              {teamDisplayName(teamNames, line.teamNumber, (n) => t('teamLabel', { number: n }))}
            </p>
            <p className="mt-0.5 break-words font-serif text-[13px] font-medium text-text">
              {firstNames || t('noPlayers')}
            </p>
          </div>
          <div className="ml-auto text-right">
            <span
              className="score-num block text-[22px] leading-none tracking-[-0.02em] text-text"
              data-testid={toParFirst ? 'bb-team-vs-par' : 'bb-team-total'}
            >
              {headline.text}
            </span>
            <span
              className="mt-1 block text-xs font-semibold tabular-nums text-muted"
              data-testid={toParFirst ? 'bb-team-total' : 'bb-team-vs-par'}
            >
              {toParFirst ? (
                // Two short lines, as in the app, so the names keep their room.
                <>
                  <span className="block">{t('vsParLabel')}</span>
                  <span className="block">{line.total} {t('slagLabel')}</span>
                </>
              ) : (
                `${formatVsPar(vsPar)} ${ts('parLabel')}`
              )}
            </span>
          </div>
        </div>
        {/* A line of its own, as in the app: beside the names it was cut on a phone. */}
        {(behind || isTied) && (
          <p data-testid="row-standing" className="mt-0.5 text-[13px] text-muted">
            {behind && (
              <>
                <span className="tabular-nums">+{gap}</span> {ts('behindWinner')}
              </>
            )}
            {behind && isTied && ' · '}
            {isTied &&
              (line.rank === 1 ? (
                // Delt ledelse: løft merket fra muted «delt» til eksplisitt
                // «Delt 1. plass» i accent — raden er en medvinner (#1372).
                <span className="font-semibold text-accent-text">
                  {t('tiedRank', { rank: line.rank })}
                </span>
              ) : (
                ts('tiedLabel')
              ))}
          </p>
        )}
        {showHoles && (
          <p data-testid="row-holes" className="mt-0.5 text-[12px] tabular-nums text-muted">
            {t('holesPlayedCount', { count: teamHolesPlayed(line) })}
          </p>
        )}
      </div>
    </>
  );

  return (
    <li
      className="list-none"
      data-testid="bb-team"
      data-team={line.teamNumber}
      data-rank={line.rank}
    >
      {href ? (
        <SmartLink href={href} className={rowClassName} style={rowStyle}>
          {rowContent}
          {/* Chevronen er lenke-affordansen — den følger lenken ut på de
              offentlige flatene, i stedet for å love en side som ikke finnes. */}
          <ChevronRightIcon className="shrink-0 text-muted" />
        </SmartLink>
      ) : (
        <div className={rowClassName} style={rowStyle}>
          {rowContent}
        </div>
      )}
    </li>
  );
}
