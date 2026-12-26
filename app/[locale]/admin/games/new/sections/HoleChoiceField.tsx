'use client';

/**
 * «Hull» on «Hvor og når?» (#3198): how many of the course's holes the match
 * plays. It stands straight under the course, because what can be chosen
 * follows from the course: all 18, the front nine or the back nine, or on a
 * nine-hole course once or twice round. The rule is `lib/games/holeChoice.ts`.
 *
 * No `name`: the form posts the always-mounted `hole_choice` mirror in
 * GameWizard / GameForm (#1011).
 */

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { CARD_FIELD_HINT } from '@/components/ui/CardField';
import { FormSection } from '@/components/ui/FormSection';
import { PillRadio } from '@/components/ui/PillRadio';
import { holeChoiceLabelKey, holeChoicesFor, type HoleChoice } from '@/lib/games/holeChoice';

export function HoleChoiceField({
  value,
  nineHoles,
  onChange,
}: {
  value: HoleChoice;
  nineHoles: boolean;
  onChange: (next: HoleChoice) => void;
}) {
  const t = useTranslations('wizard.sections.basics');
  const hintId = useId();
  const twice = nineHoles && value === 'full';
  return (
    <FormSection legend={t('holesLabel')} variant="bare" data-testid="hole-choice">
      <div
        role="radiogroup"
        aria-label={t('holesLabel')}
        aria-describedby={twice ? hintId : undefined}
        className="flex flex-wrap gap-2"
      >
        {holeChoicesFor(nineHoles).map((choice) => (
          <PillRadio key={choice} value={choice} checked={value === choice} onChange={() => onChange(choice)}>
            {t(holeChoiceLabelKey(choice, nineHoles))}
          </PillRadio>
        ))}
      </div>
      {twice && (
        <p id={hintId} className={`${CARD_FIELD_HINT} px-1`}>
          {t('holesTwiceHint')}
        </p>
      )}
    </FormSection>
  );
}
