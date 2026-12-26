'use client';

import { useCallback, useEffect, useState, type CSSProperties, type JSX } from 'react';
import { useTranslations } from 'next-intl';
import { useModalFocus } from '@/hooks/useModalFocus';
import { useUnsavedChoices } from '@/hooks/useUnsavedChoices';
import { dismissUnsavedChoices, startChoiceSave, unsavedError } from '@/lib/choices/unsavedChoices';
import { setWolfChoice, type SetWolfChoiceError } from '@/lib/wolf/setWolfChoice';
import type { WolfChoice, WolfHoleChoice } from '@/lib/scoring/modes/types';
import type { WolfPayout } from '@/lib/wolf/wolfPayout';

export interface WolfChoiceModalOtherPlayer {
  userId: string;
  name: string;
}

export interface WolfChoiceModalProps {
  isOpen: boolean;
  gameId: string;
  holeNumber: number;
  wolfUserId: string;
  /** De andre spillerne i flighten (alle bortsett fra Wolf — n-1 stk). */
  otherPlayers: WolfChoiceModalOtherPlayer[];
  /**
   * Gevinsten ganger innsatsen på hullet (#2313), fra `useWolfHole`. Null i et
   * reveal-spill som pågår: da viser valget verken poeng eller innsats (#2314).
   */
  payout: WolfPayout | null;
  /** Innsatsen på hullet. Over 1 etter delte hull, og da sier valget fra. */
  stake: number;
  /**
   * #2314: catch-up-regelen ga hullet til den som ligger sist. Merket står
   * også i et reveal-spill som pågår, men da uten `catchUpGap`.
   */
  catchUp?: boolean;
  /** Avstanden til lederen før hullet. Null i et reveal-spill som pågår. */
  catchUpGap?: number | null;
  /** Valget som gjelder nå, når ulven endrer det: merkes, og gangen vises ikke. */
  current?: Pick<WolfHoleChoice, 'choice' | 'partnerUserId'> | null;
  onClose: () => void;
  /**
   * Trigges etter at server-action har lagret valget. Lar parent mutere lokal
   * state umiddelbart (uten å vente på realtime-broadcast).
   */
  onChoiceSaved: (choice: WolfChoice, partnerUserId: string | null) => void;
}

// Every code `setWolfChoice` can answer with, and its message key. `satisfies`
// makes the compiler ask for a line here when the action gets a new code, so
// no refusal can fall through to «Noe gikk galt».
const WOLF_ERROR_KEYS = {
  not_authenticated: 'errors.not_authenticated',
  invalid_choice: 'errors.invalid_choice',
  partner_required: 'errors.partner_required',
  partner_must_be_null: 'errors.partner_must_be_null',
  partner_cannot_be_wolf: 'errors.partner_cannot_be_wolf',
  invalid_hole: 'errors.invalid_hole',
  not_wolf_on_hole: 'errors.not_wolf_on_hole',
  game_not_active: 'errors.game_not_active',
  partner_not_in_game: 'errors.partner_not_in_game',
  hole_taken: 'errors.hole_taken',
  rls_denied: 'errors.rls_denied',
  save_failed: 'errors.save_failed',
} as const satisfies Record<SetWolfChoiceError, `errors.${string}`>;

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.55)',
  display: 'flex',
  alignItems: 'flex-end',
  justifyContent: 'center',
  zIndex: 1000,
  padding: 16,
};

const cardStyle: CSSProperties = {
  width: '100%',
  maxWidth: 480,
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 18,
  padding: 18,
  boxShadow: '0 -12px 32px rgba(0, 0, 0, 0.18)',
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  maxHeight: 'calc(100dvh - 32px)',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
};

const headerStyle: CSSProperties = {
  fontFamily: 'var(--font-serif)',
  fontSize: 22,
  fontWeight: 500,
  color: 'var(--text)',
  margin: 0,
  textAlign: 'center',
};

const subHeaderStyle: CSSProperties = {
  fontFamily: 'var(--font-sans)',
  fontSize: 13,
  color: 'var(--text-muted)',
  textAlign: 'center',
  margin: 0,
  marginBottom: 4,
};

const buttonBaseStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  position: 'relative',
  alignItems: 'flex-start',
  width: '100%',
  minHeight: 56,
  padding: '12px 16px',
  borderRadius: 12,
  border: '1px solid var(--border)',
  background: 'var(--surface-2)',
  color: 'var(--text)',
  fontFamily: 'var(--font-sans)',
  fontSize: 16,
  fontWeight: 600,
  textAlign: 'left',
  cursor: 'pointer',
};

const buttonAccentStyle: CSSProperties = {
  ...buttonBaseStyle,
  borderColor: 'var(--accent)',
  background: 'var(--primary-soft)',
};

/** Appens `chosenFill`: tydelig mørkere enn fyllet Lone og Blind har fra før. */
const currentStyle: CSSProperties = {
  border: '2px solid var(--primary)',
  // Plass til merket «Valgt nå» til høyre, også ved lange navn.
  padding: '11px 72px 11px 15px',
  background: 'color-mix(in srgb, var(--primary) 28%, var(--surface))',
};

const currentTagStyle: CSSProperties = {
  position: 'absolute',
  right: 16,
  top: '50%',
  transform: 'translateY(-50%)',
  fontSize: 12,
  fontWeight: 600,
};

const tagStyle: CSSProperties = {
  alignSelf: 'center',
  fontFamily: 'var(--font-sans)',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--primary)',
  border: '1px solid var(--primary)',
  borderRadius: 999,
  padding: '3px 9px',
};

const kickerStyle: CSSProperties = {
  fontFamily: 'var(--font-sans)',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--text-muted)',
  margin: '4px 0 0',
};

const stepsStyle: CSSProperties = {
  margin: 0,
  padding: '12px 12px 12px 34px',
  background: 'var(--primary-soft)',
  borderRadius: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  fontFamily: 'var(--font-sans)',
  fontSize: 14,
  lineHeight: 1.4,
  color: 'var(--text)',
};

const subtitleStyle: CSSProperties = {
  fontFamily: 'var(--font-sans)',
  fontSize: 12,
  fontWeight: 400,
  color: 'var(--text-muted)',
};

const errorStyle: CSSProperties = {
  fontFamily: 'var(--font-sans)',
  fontSize: 13,
  color: 'var(--danger)',
  textAlign: 'center',
  margin: 0,
};

const dividerStyle: CSSProperties = {
  height: 1,
  background: 'var(--border)',
  margin: '6px 0',
};

const closeRowStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'center',
  paddingTop: 4,
};

const closeButtonStyle: CSSProperties = {
  background: 'transparent',
  border: 'none',
  color: 'var(--text-muted)',
  fontFamily: 'var(--font-sans)',
  fontSize: 13,
  padding: '8px 14px',
  minHeight: 44,
  cursor: 'pointer',
};

export function WolfChoiceModal(props: WolfChoiceModalProps): JSX.Element | null {
  const t = useTranslations('holes.wolf');
  const tUnsaved = useTranslations('holes.unsavedChoice');
  const {
    isOpen,
    gameId,
    holeNumber,
    wolfUserId,
    otherPlayers,
    payout,
    stake,
    catchUp = false,
    catchUpGap = null,
    current = null,
    onClose,
    onChoiceSaved,
  } = props;

  const [submitting, setSubmitting] = useState(false);
  // Feilen bor utenfor vinduet, så neste hull kan si fra om den.
  const error = unsavedError(useUnsavedChoices(), gameId, holeNumber, (key) => key === 'wolf');

  // Alle veier ut av vinduet. Med et lagret valg nøyer ulven seg med det, og en
  // feil gjelder ikke lenger. Uten valg står feilen til ulven har valgt.
  const settles = current !== null;
  const close = useCallback(() => {
    if (settles) dismissUnsavedChoices(gameId, holeNumber, 'wolf');
    onClose();
  }, [settles, gameId, holeNumber, onClose]);

  // Fokus inn på første valg-knapp ved åpning, og Tab holdes i modalen (#1357).
  // Fokus-retur er best-effort: modalen åpner seg selv når du er Wolf, så det
  // finnes ikke alltid en utløser-knapp å gå tilbake til.
  const { containerRef, focusFirst } = useModalFocus<HTMLDivElement>(isOpen);

  // Mens server-kallet står på er hvert fokuserbart element disabled, og
  // nettleseren slipper fokus ut på <body>. Når kallet er ferdig — typisk fordi
  // det kom en feilmelding og knappene våknet igjen — henter vi fokus inn.
  useEffect(() => {
    if (!isOpen || submitting) return;
    const card = containerRef.current;
    if (!card) return;
    const active = document.activeElement;
    if (!card.contains(active) || active === card) focusFirst();
  }, [isOpen, submitting, containerRef, focusFirst]);

  // Escape lukker (men kun hvis vi ikke er midt i en server-call).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, submitting, close]);

  if (!isOpen) return null;

  const isCurrent = (choice: WolfChoice, partnerUserId: string | null) =>
    current?.choice === choice && (current.partnerUserId ?? null) === partnerUserId;
  /** Knappens drakt og merke, likt for alle tre valgene. */
  const choiceProps = (choice: WolfChoice, partnerUserId: string | null, base: CSSProperties) => {
    const chosen = isCurrent(choice, partnerUserId);
    // `borderColor` ligger i drakten til Lone og Blind og ville slått `border`.
    const { borderColor, ...rest } = base;
    return {
      'aria-pressed': current ? chosen : undefined,
      style: chosen
        ? { ...rest, ...currentStyle }
        : { ...rest, border: `1px solid ${borderColor ?? 'var(--border)'}` },
    };
  };
  const subtitleFor = (chosen: boolean): CSSProperties =>
    chosen ? { ...subtitleStyle, color: 'var(--text)' } : subtitleStyle;
  const currentTag = <span style={currentTagStyle}>{t('current')}</span>;

  async function submitChoice(
    choice: WolfChoice,
    partnerUserId: string | null,
  ) {
    if (submitting) return;
    setSubmitting(true);
    const save = startChoiceSave({ gameId, holeNumber, keys: ['wolf'], what: tUnsaved('wolf') });
    try {
      const result = await setWolfChoice({
        gameId,
        holeNumber,
        wolfUserId,
        choice,
        partnerUserId,
      });
      if (result.ok) {
        save.saved();
        onChoiceSaved(choice, partnerUserId);
        onClose();
      } else {
        // The fallback is for a code this bundle does not know: an older tab
        // talking to a newer server.
        save.failed(t(WOLF_ERROR_KEYS[result.error] ?? 'errors.unknown'));
      }
    } catch (e) {
      console.error('[WolfChoiceModal] setWolfChoice threw', e);
      save.failed(t('errors.unknown'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wolf-modal-title"
      data-testid="wolf-choice-modal"
      style={backdropStyle}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) close();
      }}
    >
      {/* tabIndex={-1}: fokus må kunne parkeres på kortet mens alle knappene
          er disabled under et server-kall (aldri i tab-rekkefølgen). */}
      <div ref={containerRef} tabIndex={-1} style={cardStyle}>
        {catchUp && (
          <span data-testid="wolf-catch-up" style={tagStyle}>
            {t('catchUpTag')}
          </span>
        )}
        <h2 id="wolf-modal-title" style={headerStyle}>
          {t('modalTitle')}
        </h2>
        {catchUp && catchUpGap != null && (
          <p data-testid="wolf-catch-up-line" style={subHeaderStyle}>
            {t('catchUpLineSelf', { gap: catchUpGap })}
          </p>
        )}
        {/* #2314: gangen i hullet. «Velg partner» alene sa ikke at ulven
            slår sist og svarer etter hvert utslag, eller at blind meldes
            først. */}
        {!current && (
          <>
            <p style={kickerStyle}>{t('flowKicker')}</p>
            {/* Preflight fjerner listestilen; nummereringen er en del av gangen. */}
            <ol
              data-testid="wolf-flow-steps"
              className="list-decimal marker:font-semibold marker:text-primary"
              style={stepsStyle}
            >
              <li>{t('flowStep1')}</li>
              <li>{t('flowStep2')}</li>
              <li>{t('flowStep3')}</li>
              <li>{t('flowStep4')}</li>
            </ol>
          </>
        )}
        <p style={subHeaderStyle}>{t('flowHint')}</p>
        {payout && stake > 1 && (
          <p data-testid="wolf-stake-line" style={subHeaderStyle}>
            {t('stakeLine', { stake })}
          </p>
        )}

        {otherPlayers.map((p) => (
          <button
            key={p.userId}
            type="button"
            data-testid={`wolf-partner-button-${p.userId}`}
            {...choiceProps('partner', p.userId, buttonBaseStyle)}
            disabled={submitting}
            onClick={() => void submitChoice('partner', p.userId)}
          >
            {isCurrent('partner', p.userId) && currentTag}
            <span>{t('partnerButton', { name: p.name })}</span>
            {payout && (
              <span style={subtitleFor(isCurrent('partner', p.userId))}>
                {t('partnerButtonSubtitle', { points: payout.partnerEach })}
              </span>
            )}
          </button>
        ))}

        <div style={dividerStyle} />

        <button
          type="button"
          data-testid="wolf-lone-button"
          {...choiceProps('lone', null, buttonAccentStyle)}
          disabled={submitting}
          onClick={() => void submitChoice('lone', null)}
        >
          {isCurrent('lone', null) && currentTag}
          <span>{t('loneWolfButton')}</span>
          <span style={subtitleFor(isCurrent('lone', null))}>
            {payout
              ? t('loneWolfSubtitle', { points: payout.lone })
              : t('loneWolfSubtitleReveal')}
          </span>
        </button>

        <button
          type="button"
          data-testid="wolf-blind-button"
          {...choiceProps('blind', null, buttonAccentStyle)}
          disabled={submitting}
          onClick={() => void submitChoice('blind', null)}
        >
          {isCurrent('blind', null) && currentTag}
          <span>{t('blindWolfButton')}</span>
          <span style={subtitleFor(isCurrent('blind', null))}>
            {payout
              ? t('blindWolfSubtitle', { points: payout.blind })
              : t('blindWolfSubtitleReveal')}
          </span>
        </button>

        {error && (
          <p role="alert" data-testid="wolf-modal-error" style={errorStyle}>
            {error}
          </p>
        )}

        <div style={closeRowStyle}>
          <button
            type="button"
            data-testid="wolf-modal-close"
            style={closeButtonStyle}
            disabled={submitting}
            onClick={close}
          >
            {t('closeButton')}
          </button>
        </div>
      </div>
    </div>
  );
}
