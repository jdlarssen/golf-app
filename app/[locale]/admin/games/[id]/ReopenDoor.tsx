import { getTranslations } from 'next-intl/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { reopenBlock } from '@/lib/games/roundBundle';
import { SmartLink } from '@/components/ui/SmartLink';
import { ReopenGameButton } from './ReopenGameButton';

/** The button that opens a finished game again, or the reason `reopenGame` would refuse with (#3174). */
export async function ReopenDoor({
  game,
  reopenAction,
}: {
  game: Parameters<typeof reopenBlock>[1];
  reopenAction: () => Promise<void>;
}) {
  const block = await reopenBlock(getAdminClient(), game);
  if (!block) return <ReopenGameButton reopenAction={reopenAction} />;
  const [tErrors, tCta] = await Promise.all([getTranslations('admin.game.errors'), getTranslations('admin.game.cta')]);
  return (
    <p className="text-sm text-muted">
      {tErrors(block)}
      {block === 'reopen_round' && (
        <>
          {' '}
          <SmartLink
            href={`/admin/games/${game.source_game_id}`}
            className="tap-extend underline underline-offset-2 [--tap-extend:-14px_-4px]"
          >
            {tCta('roundLink')}
          </SmartLink>
        </>
      )}
    </p>
  );
}
