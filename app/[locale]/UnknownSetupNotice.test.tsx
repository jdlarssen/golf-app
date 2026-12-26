import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildMiniCupConfig } from '@/lib/games/miniCup';
import { MIXED_ROUND_READY_SETUPS } from '@/lib/games/mixedRound';
import { UnknownSetupNotice } from './UnknownSetupNotice';

/** Type C (#3199): only a setup this build cannot read has the notice. */
describe('UnknownSetupNotice', () => {
  const known = buildMiniCupConfig();
  const sixHoles = { ...known, matches: known.matches.map((m) => (m.from === 1 ? { ...m, to: 6 } : m)) };

  const card = { status: 'active', submitted_at: null, withdrawn_at: null };
  const says = 'Nettsiden kjenner ikke dette oppsettet ennå.';

  it.each<[string, string, unknown, string]>([
    ['a minicup over six holes', 'mini_cup', sixHoles, `${says} Du kan fortsatt føre slag.`],
    ['a minicup it knows', 'mini_cup', known, ''],
    ['Byttelag it cannot read, where no strokes can be entered', 'mixed_round', { kind: 'mixed_round' }, says],
    ['Byttelag it knows', 'mixed_round', MIXED_ROUND_READY_SETUPS.three_by_six, ''],
    ['another format', 'stableford', { kind: 'stableford' }, ''],
  ])('%s', (_label, game_mode, mode_config, text) => {
    const { container } = render(<UnknownSetupNotice round={{ ...card, game_mode, mode_config }} />);
    expect(container.textContent).toBe(text);
  });

  it.each([['submitted_at'], ['withdrawn_at']])('does not offer strokes when the card has %s', (field) => {
    const round = { ...card, game_mode: 'mini_cup', mode_config: sixHoles, [field]: '2026-12-26T12:00:00Z' };
    const { container } = render(<UnknownSetupNotice round={round} />);
    expect(container.textContent).toBe(says);
  });
});
