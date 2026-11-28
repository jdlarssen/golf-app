import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId } from '@/lib/api/appAuth';
import { listBlocksFor } from '@/lib/moderation/listBlocks';

// #3019: the app's «Blokkerte» list (Apple guideline 1.2). The app writes and
// removes blocks itself (RLS «user_blocks insert own» / «delete own», 0259);
// this route only adds the names, which `users` RLS may hide once the
// friendship is gone.
//
// AUTH: `authenticatedUserId` in `lib/api/appAuth.ts`. The blocker comes only
// from the validated token.
//
// WIRE (frozen — the app mirrors it in native/app/src/data/blocks.ts):
//   GET 200 { blocks: { userId: uuid, name: string | null, blockedAt: iso }[] }
//           newest first
//       401 { error: 'unauthorized' }
//       500 { error: 'load_failed' }

export async function GET(request: NextRequest) {
  try {
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    return NextResponse.json({ blocks: await listBlocksFor(userId) });
  } catch (err) {
    console.error('[api/blocks] load failed', err);
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }
}
