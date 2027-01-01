import { notFound } from 'next/navigation';
import { RealtimeMount } from './RealtimeMount';
import { UnsavedChoiceNotice } from '@/components/hole/UnsavedChoiceNotice';
import { SyncBanner } from '@/components/sync/SyncBanner';
import { SyncBoot } from '@/components/sync/SyncBoot';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { readMinTeeShots } from '@/lib/games/teeShots';
import { isUuid } from '@/lib/url/isUuid';

type Params = Promise<{ id: string }>;

export default async function GameLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Params;
}) {
  const { id } = await params;
  // A broken link is «finnes ikke»; Postgres would answer it with an error (#3199).
  if (!isUuid(id)) notFound();
  // Gate the realtime subscription on game-lifecycle: draft and scheduled
  // games have no scores yet, so the websocket subscription is pure idle
  // overhead on the waiting-room screen. GameStartListener, mounted for every
  // scheduled game with or without a tee-off, owns its own narrow
  // subscription on `games.status` that triggers router.refresh() when the
  // round starts — that re-runs this layout, sees status flipped to
  // 'active', and mounts RealtimeMount for the live round.
  //
  // Read through the same tag-cached helper the children use (hull-page,
  // leaderboard, etc.) so this layout adds zero network round-trips.
  const gwp = await getGameWithPlayers(id);
  const playable =
    gwp?.game.status === 'active' || gwp?.game.status === 'finished';
  return (
    <>
      {playable && (
        <RealtimeMount
          gameId={id}
          // #2580: only a game with «Hvem sitt utslag» on opens the tee-shot
          // channel and catch-up.
          tracksTeeShots={readMinTeeShots(gwp.game.game_mode, gwp.game.mode_config) !== null}
        />
      )}
      <SyncBoot />
      <SyncBanner gameId={id} />
      <UnsavedChoiceNotice gameId={id} />
      {children}
    </>
  );
}
