import { useTranslations } from 'next-intl';
import type { sameNameHint } from '@/lib/names/sameName';

/** Over «Legg til gjest» when the name is in the round already (`sameNameHint`). */
export function SameNameHint({ hint }: { hint: ReturnType<typeof sameNameHint> }) {
  const t = useTranslations('game.players.guestForm');
  if (!hint) return null;
  return (
    <p role="status" className="font-sans text-sm text-text">
      {t(hint.key, { name: hint.name })}
    </p>
  );
}
