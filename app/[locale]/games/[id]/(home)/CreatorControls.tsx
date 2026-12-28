import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Kicker } from '@/components/ui/Kicker';
import { SmartLink } from '@/components/ui/SmartLink';
import { type GameStatus } from '@/lib/games/status';
import { startScheduledGameAction } from '@/app/[locale]/admin/games/[id]/actions';
import { StartScheduledGameButton } from '@/app/[locale]/admin/games/[id]/StartScheduledGameButton';
import { arrangedRoundHref } from '@/lib/games/arrangedGames';
import { bundleLock, type BundleLinks, type ScheduledDoors } from '@/lib/games/roundBundle';
import { ChevronRightIcon } from '@/components/icons';

/**
 * Arrangør-kontroll for spillets oppretter: Styr spillere, Start runden nå,
 * flytt runden (#2480, bare scheduled), rediger + slett. Rediger og slett kun draft/scheduled — når runden har
 * startet er handicaps frosset og scores finnes, så spillet er effektivt låst
 * (sletting av active/finished er admin-only, eier-beslutning #428). Returnerer
 * null for finished, så den kan rendres ubetinget (gated på isCreator av
 * kalleren) i venterommet, hovedvisningen og arrangørvisningen.
 *
 * #2202: «Start runden nå» for scheduled. Utkast får ingen start (#1062), og en
 * match som venter på runden den leser, starter med den (#3174, `doors`).
 * Tekstene til knappen løses her på serveren: spillsiden har ikke
 * `admin`-namespacet på klienten (#2227).
 */
export function CreatorControls({
  gameId,
  status,
  hasTeeOff,
  game,
  doors,
  startBlocked = false,
}: {
  gameId: string;
  status: GameStatus;
  /** #3174: without a stored tee-off the move page sets the first one. */
  hasTeeOff: boolean;
  /** #3174: a round card and its matches are set up from the cup, so no «Rediger». */
  game: BundleLinks;
  /** #3174: what the server lets through while the game is scheduled. */
  doors: Pick<ScheduledDoors, 'start' | 'time' | 'alone'>;
  /** #3174: `CreatorStartBlockNotice` stands above and says why the start is refused. */
  startBlocked?: boolean;
}) {
  const t = useTranslations('game.home');
  const tButtons = useTranslations('admin.game.buttons');
  const tErrors = useTranslations('admin.game.errors');
  const why = doors.alone?.why;
  // Pre-start: edit + delete the whole game. Roster management («Styr spillere»)
  // opens once registration is live and stays available through active play
  // (where it becomes withdraw + approval-override). Finished → nothing.
  const preStart = status === 'draft' || status === 'scheduled';
  const lock = bundleLock(game);
  const showRoster = status === 'scheduled' || status === 'active';
  if (!preStart && !showRoster) return null;
  return (
    <div className="pt-2">
      <Kicker tone="muted" className="mb-2">
        {t('arrangerSection')}
      </Kicker>
      <div className="space-y-2">
        {showRoster && (
          <SmartLink href={`/games/${gameId}/spillere`} className="block">
            <Card className="min-h-[44px] flex items-center justify-between transition-colors hover:border-primary/30">
              <span className="text-base font-medium text-text">
                {t('managePlayersLink')}
              </span>
              <ChevronRightIcon className="shrink-0 text-muted" />
            </Card>
          </SmartLink>
        )}
        {status === 'scheduled' && doors.start && why && (
          <p className="text-sm text-muted" data-testid="start-alone-why">
            {tErrors(startBlocked ? `${why}_blocked` : why)}
          </p>
        )}
        {status === 'scheduled' && doors.start && (
          <StartScheduledGameButton
            startAction={startScheduledGameAction.bind(null, gameId, 'game')}
            label={tButtons(doors.alone ? 'startMatchNow' : 'startRoundNow')}
            confirmText={tButtons(doors.alone ? 'startMatchConfirm' : 'startRoundConfirm')}
          />
        )}
        {status === 'scheduled' && doors.time && (
          // #2480: a new day or time, and the group told. A draft has nobody
          // to tell yet, so it moves in «Rediger».
          <SmartLink href={`/games/${gameId}/flytt`} data-testid="creator-move-link" className="block">
            <Card className="min-h-[44px] flex items-center justify-between transition-colors hover:border-primary/30">
              <span className="text-base font-medium text-text">
                {t(hasTeeOff ? 'moveGameLink' : 'setTeeOffLink')}
              </span>
              <ChevronRightIcon className="shrink-0 text-muted" />
            </Card>
          </SmartLink>
        )}
        {preStart && !lock && (
          // #2269: a draft resumes the wizard; `?step=5` lands on «Klar?»
          // instead of step 1 with choices already made, as admin's draft
          // button does (#1385). A scheduled game opens the form, no steps.
          <SmartLink
            href={
              status === 'draft'
                ? arrangedRoundHref('draft', gameId, false)
                : `/games/${gameId}/rediger`
            }
            data-testid="creator-edit-link"
            className="block"
          >
            <Card className="min-h-[44px] flex items-center justify-between transition-colors hover:border-primary/30">
              <span className="text-base font-medium text-text">
                {t('editGameLink')}
              </span>
              <ChevronRightIcon className="shrink-0 text-muted" />
            </Card>
          </SmartLink>
        )}
        {preStart && lock !== 'derived_match_locked' && (
          <SmartLink href={`/games/${gameId}/slett`} data-testid="creator-delete-link" className="block">
            <Card className="min-h-[44px] flex items-center justify-between transition-colors hover:border-danger/40">
              {/* #2481 (the owner, 29.10): a scheduled round is cancelled,
                  a draft is deleted. */}
              <span className="text-base font-medium text-danger">
                {status === 'scheduled' ? t('cancelRoundLink') : t('deleteGameLink')}
              </span>
              <ChevronRightIcon className="shrink-0 text-muted" />
            </Card>
          </SmartLink>
        )}
      </div>
    </div>
  );
}
