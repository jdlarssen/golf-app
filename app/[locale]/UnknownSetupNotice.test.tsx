import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildMiniCupConfig } from '@/lib/games/miniCup';
import { UnknownSetupNotice } from './UnknownSetupNotice';

/** Type C (#3199): only a minicup this build cannot read has the notice. */
describe('UnknownSetupNotice', () => {
  const known = buildMiniCupConfig();
  const sixHoles = { ...known, matches: known.matches.map((m) => (m.from === 1 ? { ...m, to: 6 } : m)) };

  it.each<[string, string, unknown, string]>([
    ['a minicup over six holes', 'mini_cup', sixHoles, 'Nettsiden kjenner ikke dette oppsettet ennå. Du kan fortsatt føre slag.'],
    ['a minicup it knows', 'mini_cup', known, ''],
    ['another format', 'stableford', { kind: 'stableford' }, ''],
  ])('%s', (_label, game_mode, mode_config, text) => {
    const { container } = render(<UnknownSetupNotice round={{ game_mode, mode_config }} />);
    expect(container.textContent).toBe(text);
  });
});
