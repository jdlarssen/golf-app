'use client';

import { useActionState, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Input } from '@/components/ui/Input';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { SegmentedField } from '@/components/ui/SegmentedField';
import { fromSignedHcp } from '@/lib/handicap/sign';
import { formatGolfboxHcp } from '@/lib/handicap/signFormat';
import { HCP_MAX } from '@/lib/users/profileInput';
import { Banner } from '@/components/ui/Banner';
import type { ProfileFormState } from './actions';

type Gender = 'mens' | 'ladies';
type Level = 'junior' | 'normal' | 'senior';

type InitialValues = {
  name: string;
  nickname: string;
  /** Lagret (signert) hcp-index som streng, f.eks. «25.5» eller «-1.5», eller «». */
  hcpIndex: string;
  gender: Gender | null;
  level: Level;
};

type Props = {
  email: string;
  initial: InitialValues;
  /** updateProfile: a refused save returns `{ error }`, and the form keeps what was typed. */
  action: (prev: ProfileFormState, formData: FormData) => Promise<ProfileFormState>;
  /**
   * The stored handicap is over a month old (`isHandicapStale`). An unchanged
   * form can then be sent as «Handicapet stemmer», which stamps the handicap as
   * checked (audit 2026-11-20).
   */
  stale?: boolean;
  /**
   * Optional same-origin path the action should redirect to on success.
   * Already validated by `safeInternalPath` upstream — rendered as a hidden input.
   */
  next?: string | null;
};

function DisclosureChevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`h-4 w-4 shrink-0 text-muted transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

const INPUT_CLASS =
  'w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-text placeholder-muted/70 focus:border-accent transition-[border-color,box-shadow] duration-150';

/** Splitt lagret signert hcp-streng til magnitude-streng + plus-flagg. */
function splitInitialHcp(signed: string): { magnitude: string; isPlus: boolean } {
  const trimmed = signed.trim();
  if (trimmed === '') return { magnitude: '', isPlus: false };
  const parsed = Number.parseFloat(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed)) return { magnitude: '', isPlus: false };
  const { magnitude, isPlus } = fromSignedHcp(parsed);
  return { magnitude: String(magnitude), isPlus };
}

/**
 * Next keeps the page alive while it is hidden, with the fields as they were. A
 * new saved value starts the form over; otherwise the next save would write the
 * old handicap back over the new one.
 */
export function ProfileFormBody(props: Props) {
  const { name, nickname, hcpIndex, gender, level } = props.initial;
  return <ProfileFormFields key={JSON.stringify([name, nickname, hcpIndex, gender, level])} {...props} />;
}

function ProfileFormFields({
  email,
  initial,
  action,
  stale = false,
  next,
}: Props) {
  const locale = useLocale();
  const t = useTranslations('profile.form');
  const tErrors = useTranslations('profile.errors');
  const [state, formAction] = useActionState(action, { error: null });
  const initialHcp = useMemo(() => splitInitialHcp(initial.hcpIndex), [initial.hcpIndex]);

  const [name, setName] = useState(initial.name);
  const [nickname, setNickname] = useState(initial.nickname);
  const [magnitude, setMagnitude] = useState(initialHcp.magnitude);
  const [isPlus, setIsPlus] = useState(initialHcp.isPlus);
  const [gender, setGender] = useState<Gender | null>(initial.gender);
  const [level, setLevel] = useState<Level>(initial.level);

  // Golfprofil-feltene (kjønn/spillerklasse) ligger bak en disclosure for å
  // holde skjemaet kort. Åpen som standard når kjønn ennå ikke er satt, så
  // gender-soft-prompten (#kjonn-ankeret) treffer et synlig felt.
  const [showMore, setShowMore] = useState(initial.gender === null);

  useEffect(() => {
    function openIfKjonn() {
      if (window.location.hash === '#kjonn') {
        setShowMore(true);
        setTimeout(() => {
          const el = document.getElementById('kjonn');
          if (!el) return;
          const prefersReduced = window.matchMedia(
            '(prefers-reduced-motion: reduce)',
          ).matches;
          el.scrollIntoView({
            behavior: prefersReduced ? 'auto' : 'smooth',
            block: 'center',
          });
          // Move focus to the fieldset so keyboard/AT users land at the field.
          el.focus({ preventScroll: true });
        }, 0);
      }
    }
    openIfKjonn();
    window.addEventListener('hashchange', openIfKjonn);
    return () => window.removeEventListener('hashchange', openIfKjonn);
  }, []);

  const dirty =
    name.trim() !== initial.name.trim() ||
    nickname.trim() !== initial.nickname.trim() ||
    magnitude.trim() !== initialHcp.magnitude.trim() ||
    isPlus !== initialHcp.isPlus ||
    gender !== initial.gender ||
    level !== initial.level;

  // An unchanged form is a confirmation of the handicap, and only worth sending
  // when the handicap is stale and has a value to confirm.
  const confirmOnly = !dirty && stale && initialHcp.magnitude !== '';

  // Bekreftelses-linja under hcp-raden: når plusshandicap er på, bekrefter vi
  // hva som lagres (sikkerhetsnett mot stille feil-oppsett). Ferskheten står
  // én gang, i profilhodet over skjemaet (#2709).
  const magnitudeNum = Number.parseFloat(magnitude.replace(',', '.'));
  const hasMagnitude = Number.isFinite(magnitudeNum);

  const GENDER_OPTIONS = [
    { value: 'mens', label: t('genderMale') },
    { value: 'ladies', label: t('genderFemale') },
  ];
  const LEVEL_OPTIONS = [
    { value: 'junior', label: t('levelJunior') },
    { value: 'normal', label: t('levelAdult') },
    { value: 'senior', label: t('levelSenior') },
  ];

  return (
    <form action={formAction} className="space-y-3">
      {next ? <input type="hidden" name="next" value={next} /> : null}

      {state.error !== null && <Banner tone="error">{tErrors(state.error)}</Banner>}

      <Input
        id="name"
        name="name"
        type="text"
        label={t('nameLabel')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoComplete="name"
        required
      />

      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-[1_1_6rem]">
          <Input
            id="nickname"
            name="nickname"
            type="text"
            label={t('nicknameLabel')}
            placeholder={t('nicknamePlaceholder')}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            autoComplete="nickname"
          />
        </div>
        <div className="w-[9.25rem] max-w-full shrink-0">
          <label
            htmlFor="hcp_index"
            className="block text-sm font-medium text-text mb-1.5"
          >
            {t('handicapLabel')}
          </label>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setIsPlus((v) => !v)}
              aria-pressed={isPlus}
              aria-label={t('plusHandicapAriaLabel')}
              className={`flex min-h-[46px] w-11 shrink-0 items-center justify-center rounded-xl border text-lg font-semibold transition-colors duration-150 ${
                isPlus
                  ? 'border-primary bg-primary-soft text-text shadow-[inset_0_0_0_1px_var(--primary)]'
                  : 'border-border bg-surface text-muted hover:text-text'
              }`}
            >
              +
            </button>
            <input
              id="hcp_index"
              name="hcp_index"
              type="number"
              inputMode="decimal"
              step="0.1"
              min={0}
              max={HCP_MAX}
              required
              value={magnitude}
              onChange={(e) => setMagnitude(e.target.value)}
              className={`${INPUT_CLASS} score-num min-w-0`}
            />
          </div>
        </div>
      </div>

      {/* Skjult flagg for plusshandicap — action regner ut signert verdi. */}
      <input type="hidden" name="hcp_plus" value={isPlus ? 'on' : ''} />

      {isPlus && hasMagnitude ? (
        <p className="-mt-1 text-xs text-muted">
          {t('savedAsPrefix')}{' '}
          <span className="font-medium text-text">
            {formatGolfboxHcp(magnitudeNum, true, locale)}
          </span>{' '}
          {t('savedAsSuffix')}
        </p>
      ) : null}

      <div className="border-t border-border/60 pt-3 dark:border-border/80">
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          aria-expanded={showMore}
          aria-controls="profile-more-settings"
          className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="font-sans text-xs font-semibold text-muted">
              {t('golfProfileLabel')}
            </span>
            {!showMore && (gender || level) && (
              <span className="font-sans text-[11px] text-muted truncate" aria-hidden="true">
                ·{' '}
                {[
                  gender === 'mens'
                    ? t('genderMale')
                    : gender === 'ladies'
                      ? t('genderFemale')
                      : null,
                  level === 'junior'
                    ? t('levelJunior')
                    : level === 'senior'
                      ? t('levelSenior')
                      : t('levelAdult'),
                ]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            )}
          </span>
          <DisclosureChevron open={showMore} />
        </button>

        <div
          id="profile-more-settings"
          className={showMore ? 'mt-3 space-y-5' : 'hidden'}
        >
          <SegmentedField
            id="kjonn"
            legend={t('genderLegend')}
            options={GENDER_OPTIONS}
            value={gender}
            onChange={(v) => setGender(v as Gender)}
            hint={t('genderHint')}
          />
          <input type="hidden" name="gender" value={gender ?? ''} />

          <SegmentedField
            legend={t('levelLegend')}
            options={LEVEL_OPTIONS}
            value={level}
            onChange={(v) => setLevel(v as Level)}
            hint={t('levelHint')}
          />
          <input type="hidden" name="level" value={level} />
        </div>
      </div>

      <p className="border-t border-border/60 pt-3 text-xs text-muted dark:border-border/80">
        {t('emailPrefix')} <span className="break-words text-text">{email}</span> · {t('emailLine')}
      </p>

      <SaveRow dirty={dirty} confirmOnly={confirmOnly} />
    </form>
  );
}

/**
 * «Lagre» while something changed; «Handicapet stemmer» on an unchanged form
 * with a stale handicap (audit 2026-11-20); otherwise a grey «Lagre» and why.
 */
function SaveRow({ dirty, confirmOnly }: { dirty: boolean; confirmOnly: boolean }) {
  const t = useTranslations('profile.form');
  const idle = !dirty && !confirmOnly;
  return (
    <div className="pt-2">
      <SubmitButton pendingLabel={t('savePending')} disabled={idle}>
        {confirmOnly ? t('confirmButton') : t('saveButton')}
      </SubmitButton>
      {idle && (
        <p aria-live="polite" className="mt-1.5 text-xs text-muted">
          {t('saveHint')}
        </p>
      )}
    </div>
  );
}
