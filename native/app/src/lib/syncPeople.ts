// native/app/src/lib/syncPeople.ts
// Rundens spillere slik varslene om slag trenger dem (`lib/sync/refusedStrokes.ts`):
// navnet, og om kortet er låst. Regelen er den delte; her er bare bundelens felter.
// En avledet kamp viser kortets varsler, og da er det kortets spillere (`sourcePeople`).
import { syncPeople, type SyncPerson } from '../../../../lib/sync/refusedStrokes';
import type { GameBundle } from '../data/gameBundle';

export function bundleSyncPeople(bundle: Pick<GameBundle, 'game' | 'players' | 'sourcePeople'> | null): SyncPerson[] {
  if (!bundle) return [];
  if (bundle.sourcePeople) return bundle.sourcePeople;
  return syncPeople(
    bundle.players.map((p) => ({
      user_id: p.userId,
      name: p.name,
      nickname: p.nickname,
      submitted_at: p.submittedAt,
      withdrawn_at: p.withdrawnAt,
    })),
    bundle.game.status,
  );
}
