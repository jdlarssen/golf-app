'use client';

import { useEffect, useState, type JSX } from 'react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Kicker } from '@/components/ui/Kicker';
import { ConfettiBurst } from './ConfettiBurst';
import type {
  MatchplayHoleResult,
  MatchplayMatchResult,
} from '@/lib/scoring/modes/types';

/**
 * Én side i duellkortet. `label` er spillernavn (singles) eller lagnavn
 * (fourball/foursomes); `sublines` er detaljer under navnet — HCP for
 * singles, spillernavn + lag-HCP for lagformatene.
 */
export interface DuelSide {
  label: string;
  sublines?: string[];
}

export interface MatchplayDuelCardProps {
  /** Spill-id — del av sessionStorage-nøkkelen for konfetti. */
  gameId: string;
  /**
   * Konfetti-nøkkel-prefiks. Hver konsument beholder sitt historiske prefiks
   * (`torny-matchplay-result-confetti-seen-` osv.) så "seen"-state ikke
   * nullstilles av redesignet.
   */
  storagePrefix: string;
  /**
   * Prefiks for data-testid-er (`matchplay` | `fourball` | `foursomes`) —
   * bevarer eksisterende test-kontrakter per view.
   */
  testIdPrefix: string;
  sideA: DuelSide;
  sideB: DuelSide;
  /** Per-hull-utfall i hull-rekkefølge — driver momentum-strip + hull vunnet. */
  holeResults: MatchplayHoleResult[];
  /** Løpende match-status fra scoring-laget (positiv = side 1 leder). */
  holesUp: number;
  holesPlayed: number;
  /** Matchens første hull (#3174): 10 i en match på hull 10–18. */
  firstHole: number;
  /** `null` mens matchen er live; satt når avgjort (mat-em eller 18 hull). */
  matchResult: MatchplayMatchResult | null;
}

/**
 * Duellkort for matchplay-familien (#546) — samme visuelle språk som
 * skins-duellens `HeadToHeadResult` (versus-header i spillerfarger,
 * dragkamp-bar, momentum-strip, tegnforklaring, dom), men matchplay-nativt:
 * store tall er hull vunnet, dommen snakker «3&2»/«2up»/«AS», og kortet
 * vises både live og ferdig (match-statusen ER live-historien, i motsetning
 * til skins-duellen som kun rendres for ferdige spill).
 *
 * Konfetti fyrer én gang per browser-sesjon når matchen er avgjort med
 * vinner (aldri ved AS eller live) — samme regler som de gamle bannerne.
 */
export function MatchplayDuelCard({
  gameId,
  storagePrefix,
  testIdPrefix,
  sideA,
  sideB,
  holeResults,
  holesUp,
  holesPlayed,
  firstHole,
  matchResult,
}: MatchplayDuelCardProps): JSX.Element {
  const t = useTranslations('leaderboard.duel');
  const [replayKey, setReplayKey] = useState(0);

  const hasDecidedWinner =
    matchResult !== null && matchResult.winner !== 'tied';

  useEffect(() => {
    if (!hasDecidedWinner) return;
    const key = `${storagePrefix}${gameId}`;
    try {
      if (window.sessionStorage.getItem(key) === '1') return;
      window.sessionStorage.setItem(key, '1');
    } catch {
      // Fall through — fyr konfettien uansett om storage er utilgjengelig.
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReplayKey(1);
  }, [gameId, storagePrefix, hasDecidedWinner]);

  const holesWonA = holeResults.filter((r) => r === 'side1_wins').length;
  const holesWonB = holeResults.filter((r) => r === 'side2_wins').length;

  // Dragkamp: andel av vunne hull. 0–0 tegnes 50/50.
  const total = holesWonA + holesWonB;
  const pctA = total === 0 ? 50 : Math.round((holesWonA / total) * 100);
  const pctB = 100 - pctA;

  const winner: 'a' | 'b' | null =
    matchResult === null || matchResult.winner === 'tied'
      ? null
      : matchResult.winner === 'side1'
        ? 'a'
        : 'b';

  return (
    <div className="reveal-up" style={{ animationDelay: '60ms' }}>
      <Card className="relative isolate px-4 pt-5 pb-4 shadow-[0_2px_14px_rgba(26,46,31,0.06)]">
        {replayKey > 0 && <ConfettiBurst key={replayKey} />}

        {/* Versus-header */}
        <div className="grid grid-cols-2 gap-3">
          <SidePanel
            testId={`${testIdPrefix}-side-1`}
            side={sideA}
            holesWon={holesWonA}
            colorVar="--player-a"
            isWinner={winner === 'a'}
            align="left"
            t={t}
          />
          <SidePanel
            testId={`${testIdPrefix}-side-2`}
            side={sideB}
            holesWon={holesWonB}
            colorVar="--player-b"
            isWinner={winner === 'b'}
            align="right"
            t={t}
          />
        </div>

        {/* Dragkamp: vunne hull tegnet som forhold mellom sidene */}
        <div
          data-testid={`${testIdPrefix}-duel-bar`}
          className="mt-4 flex h-3 w-full overflow-hidden rounded-full border border-border"
          role="img"
          aria-label={t('barAriaLabel', { sideA: sideA.label, holesA: holesWonA, sideB: sideB.label, holesB: holesWonB })}
        >
          <span
            className="h-full"
            style={{ width: `${pctA}%`, background: 'var(--player-a)' }}
          />
          <span
            className="h-full"
            style={{ width: `${pctB}%`, background: 'var(--player-b)' }}
          />
        </div>

        {/* Momentum-strip: ett felt per hull, farget per side */}
        <div
          data-testid={`${testIdPrefix}-duel-strip`}
          className="mt-4 flex flex-wrap justify-center gap-1"
        >
          {holeResults.map((result, i) => (
            <span
              key={i}
              className={`reveal-up h-2.5 w-2.5 rounded-[3px] ${stripCellClass(result)}`}
              style={{ animationDelay: `${40 + i * 18}ms` }}
            />
          ))}
        </div>

        {/* Tegnforklaring */}
        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10.5px] text-muted">
          <LegendDot colorVar="--player-a" label={sideA.label} />
          <LegendDot colorVar="--player-b" label={sideB.label} />
          <LegendDot muted label={t('halved')} />
        </div>

        {/* Dom */}
        <Verdict
          testIdPrefix={testIdPrefix}
          sideA={sideA}
          sideB={sideB}
          holesUp={holesUp}
          holesPlayed={holesPlayed}
          firstHole={firstHole}
          matchResult={matchResult}
          t={t}
        />
      </Card>
    </div>
  );
}

// ─── Subcomponents ───────────────────────────────────────────────────────────

function stripCellClass(result: MatchplayHoleResult): string {
  switch (result) {
    case 'side1_wins':
      return 'bg-player-a';
    case 'side2_wins':
      return 'bg-player-b';
    case 'tied':
      return 'bg-muted/40';
    default:
      return 'border border-border bg-transparent';
  }
}

function SidePanel({
  testId,
  side,
  holesWon,
  colorVar,
  isWinner,
  align,
  t,
}: {
  testId: string;
  side: DuelSide;
  holesWon: number;
  colorVar: string;
  isWinner: boolean;
  align: 'left' | 'right';
  t: ReturnType<typeof useTranslations<'leaderboard.duel'>>;
}): JSX.Element {
  const alignClass =
    align === 'left' ? 'items-start text-left' : 'items-end text-right';
  return (
    <div data-testid={testId} className={`flex flex-col gap-1 ${alignClass}`}>
      <span className="flex items-center gap-1.5">
        {isWinner && (
          <span aria-hidden className="text-[13px] text-accent">
            ★
          </span>
        )}
        <span className="font-serif text-[15px] font-medium leading-tight tracking-[-0.005em] text-text break-words">
          {side.label}
        </span>
      </span>
      <span
        className="score-num text-[40px] leading-none tracking-[-0.02em] tabular-nums"
        style={{ color: `var(${colorVar})` }}
      >
        {holesWon}
      </span>
      <span className="text-xs font-semibold text-muted">
        {t('holesWon')}
      </span>
      {side.sublines?.map((line, i) => (
        <span
          key={i}
          className="max-w-full break-words text-[11px] tabular-nums text-muted"
        >
          {line}
        </span>
      ))}
    </div>
  );
}

function LegendDot({
  colorVar,
  muted,
  label,
}: {
  colorVar?: string;
  muted?: boolean;
  label: string;
}): JSX.Element {
  return (
    <span className="inline-flex items-center gap-1">
      <span
        className={`h-2 w-2 rounded-[2px] ${muted ? 'bg-muted/40' : ''}`}
        style={colorVar ? { background: `var(${colorVar})` } : undefined}
      />
      <span className="truncate max-w-[8rem]">{label}</span>
    </span>
  );
}

/**
 * Dom-regionen nederst i kortet. Fem tilstander med samme copy som de gamle
 * status-bannerne (testid-ene `*-banner-decided`/`*-banner-tied`/`*-banner-live`
 * bevares så eksisterende test-kontrakter overlever):
 *
 *  - avgjort vinner: «{navn} vant {3&2|2up}» + «Avgjort på hull N»
 *  - uavgjort etter 18: «Matchen endte AS»
 *  - live, 0 hull: «Matchen er ikke startet ennå»
 *  - live, AS: «Alt likt etter N hull»
 *  - live, leder: «{navn} leder N up» + «Etter M hull»
 */
function Verdict({
  testIdPrefix,
  sideA,
  sideB,
  holesUp,
  holesPlayed,
  firstHole,
  matchResult,
  t,
}: {
  testIdPrefix: string;
  sideA: DuelSide;
  sideB: DuelSide;
  holesUp: number;
  holesPlayed: number;
  firstHole: number;
  matchResult: MatchplayMatchResult | null;
  t: ReturnType<typeof useTranslations<'leaderboard.duel'>>;
}): JSX.Element {
  if (matchResult !== null) {
    if (matchResult.winner === 'tied') {
      return (
        <div
          data-testid={`${testIdPrefix}-banner-tied`}
          className="mt-4 flex flex-col items-center gap-1 text-center"
        >
          <Kicker tone="muted">{t('tiedKicker')}</Kicker>
          <p className="font-serif text-[18px] font-medium leading-tight tracking-[-0.01em] text-text">
            {t('tiedText')}
          </p>
          {/* #1545: antall hull kommer fra matchen — en splittet cup-dag går
              ni hull, og «etter 18 hull» var da rett og slett feil. */}
          <p className="text-[12px] text-muted">
            {t('tiedSubtext', { holes: holesPlayed })}
          </p>
        </div>
      );
    }
    const winnerLabel =
      matchResult.winner === 'side1' ? sideA.label : sideB.label;
    return (
      <div
        data-testid={`${testIdPrefix}-banner-decided`}
        className="mt-4 flex flex-col items-center gap-1 text-center"
      >
        <Kicker tone="accent">{t('decidedKicker')}</Kicker>
        <p className="font-serif text-[18px] font-medium leading-tight tracking-[-0.01em] text-text">
          {t('decidedText', { winner: winnerLabel, formatted: matchResult.formatted })}
        </p>
        <p className="text-[12px] text-muted tabular-nums">
          {/* `decidedAtHole` teller hull i matchen; teksten sier hullets nummer. */}
          {t('decidedAtHole', { hole: firstHole + matchResult.decidedAtHole - 1 })}
        </p>
      </div>
    );
  }

  if (holesPlayed === 0) {
    return (
      <div
        data-testid={`${testIdPrefix}-banner-live`}
        className="mt-4 flex flex-col items-center gap-1 text-center"
      >
        <Kicker tone="muted">{t('liveKicker')}</Kicker>
        <p className="font-serif text-[18px] font-medium leading-tight tracking-[-0.01em] text-text">
          {t('liveNotStarted')}
        </p>
        <p className="text-[12px] text-muted">
          {t('liveNotStartedSub')}
        </p>
      </div>
    );
  }

  if (holesUp === 0) {
    return (
      <div
        data-testid={`${testIdPrefix}-banner-live`}
        className="mt-4 flex flex-col items-center gap-1 text-center"
      >
        <Kicker tone="muted">{t('liveKicker')}</Kicker>
        <p className="font-serif text-[18px] font-medium leading-tight tracking-[-0.01em] text-text tabular-nums">
          {t('liveAllSquare', { holes: holesPlayed })}
        </p>
        <p className="text-[12px] text-muted">{t('liveAllSquareSub')}</p>
      </div>
    );
  }

  const leaderLabel = holesUp > 0 ? sideA.label : sideB.label;
  const margin = Math.abs(holesUp);
  return (
    <div
      data-testid={`${testIdPrefix}-banner-live`}
      className="mt-4 flex flex-col items-center gap-1 text-center"
    >
      <Kicker tone="muted">{t('liveKicker')}</Kicker>
      <p className="font-serif text-[18px] font-medium leading-tight tracking-[-0.01em] text-text">
        {t('liveLeading', { leader: leaderLabel, margin })}
      </p>
      <p className="text-[12px] text-muted tabular-nums">
        {t('liveLeadingSub', { holes: holesPlayed })}
      </p>
    </div>
  );
}
