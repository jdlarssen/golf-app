'use client';

import { useActionState, useId } from 'react';
import { rethrowUnlessLost } from '@/lib/forms/rethrowUnlessLost';
import { useTranslations } from 'next-intl';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { addLeagueRound, type LeagueActionError } from '@/lib/league/actions';

type State = LeagueActionError & { id: string; typed?: { label: string; opensAt: string; closesAt: string } };

const KNOWN_ERRORS = ['missing', 'window', 'not_found', 'insert_failed', 'round_in_past', 'already_added', 'no_answer'] as const;

/**
 * Manual "add round" control — complements the frequency-generated rounds and
 * is the way to populate a 'custom' frequency league. Course/tee inherit from
 * the league per scope; refine the tee on the round afterwards.
 *
 * `formId` becomes the id of the round, so two presses give one round. A failed
 * try and a lost answer keep the id and the fields, and the next press is the same
 * one. Once the round is there, the form is empty with a new id.
 */
export function LigaAddRound({ leagueId, formId }: { leagueId: string; formId: string }) {
  const t = useTranslations('liga.addRound');
  // Labels point at their fields (htmlFor) so each field has a name.
  const fieldId = useId();

  const [state, action] = useActionState(
    async (prev: State, formData: FormData): Promise<State> => {
      let error = 'no_answer';
      try {
        ({ error } = await addLeagueRound(formData));
      } catch (err) {
        rethrowUnlessLost(err);
        console.error('[LigaAddRound] no answer', err);
      }
      if (!error || error === 'already_added') return { error, id: crypto.randomUUID() };
      const text = (name: string) => String(formData.get(name) ?? '');
      return { error, id: prev.id, typed: { label: text('label'), opensAt: text('opens_at'), closesAt: text('closes_at') } };
    },
    { error: '', id: formId },
  );

  const known = KNOWN_ERRORS.find((code) => code === state.error);
  const error = state.error ? t(`errors.${known ?? 'fallback'}`) : null;

  return (
    <details className="rounded-xl border border-dashed border-border bg-surface/50 p-4">
      <summary className="tap-extend cursor-pointer font-sans text-[13px] font-medium text-primary list-none [--tap-extend:-14px_0_-12px]">
        {t('summaryLabel')}
      </summary>
      <form action={action} className="mt-3 space-y-3">
        <input type="hidden" name="league_id" value={leagueId} />
        <input type="hidden" name="id" value={state.id} />
        <div>
          <label htmlFor={`${fieldId}-label`} className="block font-sans text-[12px] font-medium text-text mb-1">
            {t('nameLabel')}
          </label>
          <input
            type="text"
            id={`${fieldId}-label`}
            name="label"
            defaultValue={state.typed?.label}
            maxLength={80}
            placeholder={t('namePlaceholder')}
            className="w-full rounded-xl border border-border bg-bg px-3 py-2 font-sans text-[14px] text-text placeholder:text-muted focus:ring-2 focus:ring-primary/30 min-h-[44px]"
          />
        </div>
        {/* iOS: native datetime-local ignorerer width:100% og strekker seg
            utenfor kortet. appearance-none + min-w-0 (på input + grid-cell)
            krymper kontrollen til containeren (samme fiks som #453). */}
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label htmlFor={`${fieldId}-opens-at`} className="block font-sans text-[12px] font-medium text-text mb-1">
              {t('opensLabel')}
            </label>
            <input
              type="datetime-local"
              id={`${fieldId}-opens-at`}
              name="opens_at"
              defaultValue={state.typed?.opensAt}
              required
              className="w-full min-w-0 appearance-none rounded-xl border border-border bg-bg px-3 py-2 font-sans text-[14px] text-text focus:ring-2 focus:ring-primary/30 min-h-[44px]"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor={`${fieldId}-closes-at`} className="block font-sans text-[12px] font-medium text-text mb-1">
              {t('closesLabel')}
            </label>
            <input
              type="datetime-local"
              id={`${fieldId}-closes-at`}
              name="closes_at"
              defaultValue={state.typed?.closesAt}
              required
              className="w-full min-w-0 appearance-none rounded-xl border border-border bg-bg px-3 py-2 font-sans text-[14px] text-text focus:ring-2 focus:ring-primary/30 min-h-[44px]"
            />
          </div>
        </div>
        {error && (
          <p role="alert" className="font-sans text-[12px] text-danger">
            {error}
          </p>
        )}
        <SubmitButton variant="secondary" className="text-sm px-4 py-2 min-h-[44px]" pendingLabel={t('addPending')}>
          {t('addButton')}
        </SubmitButton>
      </form>
    </details>
  );
}
