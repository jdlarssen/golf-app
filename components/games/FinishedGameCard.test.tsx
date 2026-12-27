import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { FinishedGameCard } from './FinishedGameCard';
import { buildKnockoutBallConfig } from '@/lib/games/miniCup';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import type { FinishedGame } from '@/lib/games/getFinishedGamesForUser';
import type { ResultSummary } from '@/lib/scoring/resultSummary';

/**
 * Type C render-test (én per komponent): verifiserer integrasjonen kort +
 * `finishedResultBadge` + next-intl-katalogen — at gull-accenten slår til ved
 * egen seier, dempes ellers, og at pokal-fallbacken brukes når summary mangler.
 * Per-modus utfalls-logikken testes i `resultSummary`/`finishedResultBadge`.
 */
function makeGame(result_summary: ResultSummary | null): FinishedGame {
  return {
    id: 'g1',
    name: 'Test-runde',
    ended_at: '2026-06-12T18:00:00Z',
    game_mode: 'stableford',
    mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
    courses: { name: 'Byneset' },
    result_summary,
    // #1449: split-day cup fields — a plain finished game is not a cup half.
    tournament_id: null,
    hole_from: 1,
    hole_to: 18,
    team_number: null,
    scheduled_tee_off_at: null,
    league_round_id: null,
    tournament: null,
  };
}

describe('FinishedGameCard', () => {
  it('egen seier → gull-accent på resultat-badgen', () => {
    const { container } = render(
      <FinishedGameCard
        game={makeGame({ kind: 'placement', rank: 1, fieldSize: 4, isTeam: false })}
      />,
    );
    const badge = container.querySelector('.text-accent-text');
    expect(badge?.textContent).toContain('Du vant');
    // Ingen pokal når et resultat finnes.
    expect(container.querySelector('[data-testid="finished-card-trophy"]')).toBeNull();
  });

  it('ikke-seier → dempet badge, ingen gull-accent på teksten', () => {
    const { container } = render(
      <FinishedGameCard
        game={makeGame({ kind: 'placement', rank: 2, fieldSize: 4, isTeam: false })}
      />,
    );
    const muted = container.querySelector('span.text-muted.font-medium');
    expect(muted?.textContent).toContain('2. plass av 4');
    expect(container.querySelector('.text-accent-text')).toBeNull();
  });

  it('en ball i runde 1 av et sluttspill → «Runde 1 av 2», ingen pokal, og ballen står for seg i navnet (#3199)', () => {
    const { container, getByText } = render(
      <FinishedGameCard
        game={{
          ...makeGame(null),
          name: 'Helgecupen, runde 1, ball A',
          game_mode: 'mini_cup',
          mode_config: stampNewGameModeConfig(buildKnockoutBallConfig({ bracket: { size: 8, round: 1, ball: 1 } })),
        }}
      />,
    );
    expect(getByText('Runde 1 av 2')).toBeTruthy();
    expect(getByText('Helgecupen').className).toContain('truncate');
    expect(getByText(', runde 1, ball A').className).toContain('shrink-0');
    expect(container.querySelector('[data-testid="finished-card-trophy"]')).toBeNull();
  });

  it('manglende summary → den tegnede pokalen, ingen emoji', () => {
    const { container } = render(<FinishedGameCard game={makeGame(null)} />);
    expect(container.querySelector('[data-testid="finished-card-trophy"] svg')).not.toBeNull();
    expect(container.textContent).not.toContain('🏆');
  });
});
