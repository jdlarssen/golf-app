import { useTranslations } from 'next-intl';
import { Kicker } from '@/components/ui/Kicker';
import { roundHolesLabelKey } from '@/lib/games/holeChoice';
import { holeCountForRange } from '@/lib/games/holeScope';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import type { GameRow } from './gameHomeSelect';

/**
 * The head of every course card on `/games/[id]`: the label, the course and which
 * nine the round is over, in the words of the app's ticket (#3198). One home, so a
 * card in another state cannot leave the holes out.
 */
export function CourseHead({
  game,
  figures = null,
  beside = false,
}: {
  game: Pick<GameRow, 'courses' | 'hole_from' | 'hole_to'>;
  /** Par and length after the holes. With them, a round over all 18 says so too. */
  figures?: string | null;
  /** The tee-off stands to the right, so a long name is cut. */
  beside?: boolean;
}) {
  const t = useTranslations('game.home');
  const tHoles = useTranslations('wizard.sections.basics');
  const range = holeRangeForGame(game);
  const nineKey = roundHolesLabelKey(range, game.courses?.nine_holes === true);
  return (
    <>
      <Kicker tone="muted" className={beside ? undefined : 'mb-2'}>
        {t('courseLabel')}
      </Kicker>
      <p
        className={`font-serif text-[19px] font-medium tracking-[-0.01em] text-text ${beside ? 'mt-1 truncate' : ''}`}
      >
        {game.courses?.name ?? t('unknownCourse')}
      </p>
      {(nineKey || figures !== null) && (
        <p className="mt-1 text-xs text-muted" data-testid="course-holes">
          {nineKey ? tHoles(nineKey) : t('holeCount', { count: holeCountForRange(range) })}
          {figures}
        </p>
      )}
    </>
  );
}
