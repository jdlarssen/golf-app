import { getTranslations } from 'next-intl/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { reopenBlock } from '@/lib/games/roundBundle';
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
  return <p className="text-sm text-muted">{(await getTranslations('admin.game.errors'))(block)}</p>;
}
