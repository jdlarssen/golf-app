import { randomUUID } from 'node:crypto';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { buildKnockoutBallConfig } from '@/lib/games/miniCup';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import {
  adminClient,
  cleanupTestGame,
  deleteEphemeralPlayers,
  envReady,
  seedEphemeralPlayers,
  signInViaOtp,
  skipReason,
  type EphemeralPlayer,
} from '../_helpers/games';

/**
 * The page for a whole knockout (#3199): a player in ball B sees every ball, and somebody
 * outside it gets the page for something that does not exist, also from the ball's own page.
 *
 * The rows are made as the server makes them: two drafts with four players each, and
 * `link_knockout_round`. The switch for the format only decides what the app offers.
 */
test.describe('The page for a whole knockout (#3199) @gate', () => {
  test.skip(!envReady, skipReason);

  const knockoutId = randomUUID();
  const gameIds = [randomUUID(), randomUUID()];
  /** Four in ball A, four in ball B, and one who is in neither. */
  let players: EphemeralPlayer[] = [];

  test.beforeAll(async () => {
    players = await seedEphemeralPlayers(9);
    const admin = adminClient();
    const tee = await admin.from('tee_boxes').select('id, course_id').limit(1).single<{ id: string; course_id: string }>();
    if (tee.error) throw new Error(`no tee: ${tee.error.message}`);

    const games = await admin
      .from('games')
      .insert(
        gameIds.map((id, i) => ({
          id,
          name: `TEST-knockout ${i + 1}`,
          created_by: players[0].id,
          status: 'draft',
          game_mode: 'mini_cup',
          mode_config: stampNewGameModeConfig(
            buildKnockoutBallConfig({ bracket: { size: 8, round: 1, ball: i + 1 }, tie: 'last_hole_won' }),
          ),
          hcp_allowance_pct: 100,
          course_id: tee.data.course_id,
          tee_box_id: tee.data.id,
          scheduled_tee_off_at: new Date(Date.now() + 24 * 3600_000 + i * 600_000).toISOString(),
          registration_mode: 'invite_only',
        })),
      )
      .select('id');
    expect(games.error).toBeNull();
    expect(games.data).toHaveLength(2);

    const roster = await admin
      .from('game_players')
      .insert(
        players.slice(0, 8).map(({ id }, i) => ({
          game_id: gameIds[Math.floor(i / 4)],
          user_id: id,
          team_number: (i % 4) + 1,
          flight_number: 1,
          accepted_at: new Date().toISOString(),
        })),
      )
      .select('user_id');
    expect(roster.error).toBeNull();
    expect(roster.data).toHaveLength(8);

    const linked = await admin.rpc('link_knockout_round', {
      p_knockout_id: knockoutId,
      p_round_no: 1,
      p_game_ids: gameIds,
      p_knockout: {
        name: 'TEST-knockout',
        created_by: players[0].id,
        size: 8,
        tie: 'last_hole_won',
        draw: 'random',
        round2_for: 'all',
      },
    });
    expect(linked.error).toBeNull();
    expect(linked.data).toBe(2);
  });

  test.afterAll(async () => {
    await adminClient().from('knockouts').delete().eq('id', knockoutId);
    for (const id of gameIds) await cleanupTestGame(id);
    await deleteEphemeralPlayers(players.map(({ id }) => id));
  });

  async function as(browser: Browser, player: EphemeralPlayer, see: (page: Page) => Promise<void>) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto('/login?next=/');
    await signInViaOtp(page, player.email);
    await see(page);
    await context.close();
  }

  test('a player in ball B goes from the ball to the whole knockout, and sees both balls', async ({ browser }) => {
    await as(browser, players[4], async (page) => {
      await page.goto(`/games/${gameIds[1]}`);
      await page.getByTestId('open-knockout').click();
      await expect(page).toHaveURL(new RegExp(`/sluttspill/${knockoutId}$`));

      const tree = page.getByTestId('knockout-tree');
      // Four quarter-finals, two semifinals and the final.
      await expect(tree.getByRole('listitem')).toHaveCount(7);
      for (const gameId of gameIds) {
        await expect(tree.getByTestId(new RegExp(`^knockout-tree-${gameId}`)).first()).toBeAttached();
      }
      await expect(page.getByTestId('knockout-top')).toBeVisible();
    });
  });

  test('somebody outside it gets the page for something that does not exist', async ({ browser }) => {
    await as(browser, players[8], async (page) => {
      const notFound = page.getByTestId('not-found');
      await page.goto(`/sluttspill/${randomUUID()}`);
      await expect(notFound).toBeVisible();
      const missing = await notFound.innerText();

      await page.goto(`/sluttspill/${knockoutId}`);
      await expect(notFound).toHaveText(missing, { useInnerText: true });
      await expect(page.getByTestId('knockout-tree')).toHaveCount(0);
      await expect(page.getByTestId('knockout-top')).toHaveCount(0);

      await page.goto(`/games/${gameIds[1]}`);
      await expect(page.locator('main')).toBeVisible();
      await expect(page.getByTestId('open-knockout')).toHaveCount(0);
    });
  });
});
