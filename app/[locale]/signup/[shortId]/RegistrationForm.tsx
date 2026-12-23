'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Button, LinkButton } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { GetTheApp } from '@/components/app/GetTheApp';
import type { TestLinks } from '@/lib/app/appLaunch';
import { useRovingFocus } from '@/hooks/useRovingFocus';
import { REGISTRATION_MESSAGE_MAX } from '@/lib/games/registration';
import {
  registerForOpenGame,
  requestApproval,
  type ActionError,
  type ActionResult,
} from './actions';

type Mode = 'open' | 'manual_approval';

/** Side-data sendt ned fra serveren for matchplay åpne spill. */
export type MatchplaySideData = {
  teamSize: number;
  side1: { count: number; playerNames: string[] };
  side2: { count: number; playerNames: string[] };
};

export function RegistrationForm({
  mode,
  shortId,
  sideData = null,
  src = null,
  waitlist = false,
  testLinks,
}: {
  mode: Mode;
  shortId: string;
  sideData?: MatchplaySideData | null;
  /** #1022: rå `?src=`-verdi fra offentlig flate — sendes videre til action-en. */
  src?: string | null;
  /**
   * #2482: a full open round with a waiting list. The same request as «Be om
   * plass», without the message, under «Sett meg på ventelista»; the
   * first on the list gets the next free seat by itself.
   */
  waitlist?: boolean;
  /** #3164: the test version of the app, offered on the receipt. */
  testLinks?: TestLinks;
}) {
  const t = useTranslations('signup');
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [message, setMessage] = useState('');
  // #1792: meldingsfeltet brukes nesten aldri — kollapset bak en lenke som
  // default. QR-inngangen (?src=qr) er unntaket: der står du typisk fysisk på
  // stedet uten relasjon til arrangøren, så feltet åpnes ferdig ekspandert.
  const [showMessage, setShowMessage] = useState(src === 'qr');
  const [selectedSide, setSelectedSide] = useState<1 | 2 | null>(null);

  // Dersom bare én side har ledig plass, forhåndsvelg den.
  // Kalles kun én gang ved montering (stale fra parent server-render er OK).
  const [autoSelected] = useState<1 | 2 | null>(() => {
    if (!sideData || mode !== 'open') return null;
    const side1Full = sideData.side1.count >= sideData.teamSize;
    const side2Full = sideData.side2.count >= sideData.teamSize;
    if (!side1Full && side2Full) return 1;
    if (side1Full && !side2Full) return 2;
    return null;
  });

  // Bruk autoSelected som initial verdi hvis ingenting er eksplisitt valgt
  const activeSide = selectedSide ?? autoSelected;

  // The side picker follows the radiogroup keyboard pattern; a full side is skipped.
  const sideRovingProps = useRovingFocus<1 | 2>(
    [1, 2],
    activeSide,
    setSelectedSide,
    (side) =>
      sideData != null &&
      (side === 1 ? sideData.side1 : sideData.side2).count >= sideData.teamSize,
  );

  // The receipt replaces the form (and the button that had focus): move focus
  // to it so a screen reader reads it instead of losing its place. The Banner
  // inside is already a status region, so the wrapper gets no role of its own.
  const receiptRef = useRef<HTMLDivElement>(null);
  const showReceipt = result?.ok === true && mode === 'manual_approval';
  useEffect(() => {
    if (showReceipt) receiptRef.current?.focus();
  }, [showReceipt]);

  const handleSubmit = (form: HTMLFormElement) => {
    const data = new FormData(form);
    data.set('shortId', shortId);
    if (src) {
      data.set('src', src);
    }
    if (sideData && mode === 'open' && activeSide) {
      data.set('side', String(activeSide));
    }
    startTransition(async () => {
      const action =
        mode === 'open' ? registerForOpenGame : requestApproval;
      const res = await action(data);
      setResult(res);
      // #2482: on the list the page draws you as waiting, without the seats
      // line that still said «Fullt · 0 på venteliste» above the receipt.
      if (res.ok && waitlist) router.refresh();
    });
  };

  // Manual-approval suksess viser kvittering i stedet for form. Open-mode
  // suksess redirecter via server-action, så vi når aldri hit i den grenen.
  if (showReceipt) {
    return (
      <div ref={receiptRef} tabIndex={-1} className="space-y-3">
        <Banner tone="success" testId="request-sent-banner">
          {waitlist ? t('waitlistBanner') : t('requestSentBanner')}
        </Banner>
        {/* #2562/#3164: rendrer ingenting før appen er ute eller i test. */}
        <GetTheApp testLinks={testLinks} />
        <LinkButton href="/finn-turneringer" variant="secondary" full>
          {t('findMoreButton')}
        </LinkButton>
      </div>
    );
  }

  const errorCode =
    result && !result.ok ? (result.error as ActionError) : null;
  const errorMessage = errorCode
    ? t(`errors.${errorCode}` as Parameters<typeof t>[0])
    : null;

  // ── Side-velger for åpne matchplay-spill ──────────────────────────────
  if (sideData && mode === 'open') {
    const side1Full = sideData.side1.count >= sideData.teamSize;
    const side2Full = sideData.side2.count >= sideData.teamSize;
    const bothFull = side1Full && side2Full;

    if (bothFull) {
      return (
        <Banner tone="warning">
          {t('gameFullBanner')}
        </Banner>
      );
    }

    const spotsLabel = (count: number): string => {
      const spots = sideData.teamSize - count;
      return spots === 1 ? t('sideSpot') : t('sideSpots', { count: spots });
    };

    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit(e.currentTarget);
        }}
        className="space-y-4"
      >
        {/* Honeypot */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          aria-hidden="true"
          autoComplete="off"
          className="absolute left-[-9999px] h-0 w-0 opacity-0"
        />

        <p className="font-sans text-sm leading-relaxed text-text">
          {t('sidePickerIntro')}
        </p>

        {/* Side-kort: to kort side ved side */}
        <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label={t('sidePickerAriaLabel')}>
          {([1, 2] as const).map((sideNum, idx) => {
            const sideInfo = sideNum === 1 ? sideData.side1 : sideData.side2;
            const isFull = sideInfo.count >= sideData.teamSize;
            const isActive = activeSide === sideNum;

            return (
              <button
                key={sideNum}
                {...sideRovingProps(idx)}
                type="button"
                role="radio"
                aria-checked={isActive}
                disabled={isFull}
                onClick={() => setSelectedSide(sideNum)}
                className={[
                  'flex flex-col items-start rounded-2xl border-2 p-4 text-left transition-colors',
                  'min-h-[44px]', // tap-target
                  isFull
                    ? 'border-border bg-surface opacity-40 cursor-not-allowed'
                    : isActive
                    ? 'border-primary bg-primary/5 cursor-pointer'
                    : 'border-border bg-surface hover:border-primary/50 cursor-pointer',
                ].join(' ')}
              >
                <span className="font-serif text-[17px] font-medium tracking-[-0.01em] text-text">
                  {t('sideLabel', { n: sideNum })}
                </span>
                {sideInfo.playerNames.length > 0 && (
                  <span className="mt-1 font-sans text-xs text-muted">
                    {sideInfo.playerNames.join(', ')}
                  </span>
                )}
                <span className="mt-1.5 font-sans text-[11px] tabular-nums text-muted">
                  {isFull ? t('sideFull') : spotsLabel(sideInfo.count)}
                </span>
              </button>
            );
          })}
        </div>

        {errorMessage && (
          <div data-testid="signup-error" data-error-code={errorCode ?? undefined}>
            <Banner tone="error">{errorMessage}</Banner>
          </div>
        )}

        <Button
          type="submit"
          disabled={activeSide === null}
          pending={isPending}
          pendingLabel={t('signUpPending')}
          className="w-full"
        >
          {t('signUpButton')}
        </Button>
      </form>
    );
  }

  // ── Standard form (solo-modi eller manual_approval) ───────────────────
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit(e.currentTarget);
      }}
      className="space-y-4"
    >
      {/* Honeypot — skjult fra ekte brukere via aria-hidden + tabIndex.
          Form-filling bots populerer felt med plausible navn (website,
          url, homepage). Server-action short-circuiter til success-shape
          uten DB-write hvis dette har verdi. */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        className="absolute left-[-9999px] h-0 w-0 opacity-0"
      />

      {mode === 'manual_approval' &&
        !waitlist &&
        (showMessage ? (
          <label className="block">
            <span className="mb-1.5 block font-sans text-xs font-medium text-muted">
              {t('messageLabel')}
            </span>
            <textarea
              name="message"
              rows={3}
              maxLength={REGISTRATION_MESSAGE_MAX}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('messagePlaceholder')}
              className="w-full rounded-xl border border-border bg-surface px-4 py-3 text-sm text-text placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <span className="mt-1 block text-right font-sans text-[11px] tabular-nums text-muted">
              {message.length}/{REGISTRATION_MESSAGE_MAX}
            </span>
          </label>
        ) : (
          <button
            type="button"
            onClick={() => setShowMessage(true)}
            data-testid="add-message-link"
            className="inline-flex min-h-[44px] items-center font-sans text-sm font-medium text-primary underline underline-offset-2"
          >
            {t('addMessageLink')}
          </button>
        ))}

      {errorMessage && (
        <div data-testid="signup-error" data-error-code={errorCode ?? undefined}>
          <Banner tone="error">{errorMessage}</Banner>
        </div>
      )}

      {waitlist ? (
        <Button
          type="submit"
          variant="outline"
          pending={isPending}
          pendingLabel={t('joinWaitlistPending')}
          className="w-full text-sm font-semibold"
          data-testid="join-waitlist"
        >
          {t('joinWaitlistButton')}
        </Button>
      ) : (
        <Button
          type="submit"
          pending={isPending}
          pendingLabel={mode === 'open' ? t('signUpPending') : t('sendRequestPending')}
          className="w-full"
        >
          {mode === 'open' ? t('signUpButton') : t('sendRequestButton')}
        </Button>
      )}
    </form>
  );
}
