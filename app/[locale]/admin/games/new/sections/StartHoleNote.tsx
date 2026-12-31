'use client';

import { useTranslations } from 'next-intl';
import { showsStartHoleNote } from '@/lib/games/startHoleNote';
import type { StartType } from '@/lib/games/startType';

/** «Start på hull 1» under the setup of skins and wolf (#3174). */
export function StartHoleNote({ mode, startType }: { mode: 'skins' | 'wolf'; startType?: StartType }) {
  const t = useTranslations('wizard.sections.startHole');
  if (!showsStartHoleNote({ mode, startType })) return null;
  return (
    <p data-testid="start-hole-note" className="font-sans text-xs leading-[normal] text-muted">
      {t('note')}
    </p>
  );
}
