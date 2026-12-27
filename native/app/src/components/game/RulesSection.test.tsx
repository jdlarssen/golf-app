// native/app/src/components/game/RulesSection.test.tsx
// Type B (#3199): en ball i et sluttspill for åtte forklares ikke som en runde for fire.
import { render, screen } from '@testing-library/react-native';
import { buildKnockoutBallConfig, buildMiniCupConfig } from '../../../../../lib/games/miniCup';
import { RulesSection } from './RulesSection';

describe('RulesSection for Sluttspill', () => {
  it('for fire: semifinalene', async () => {
    await render(<RulesSection gameMode="mini_cup" modeConfig={buildMiniCupConfig()} />);
    expect(screen.getByText(/^Fire spillere spiller to semifinaler/)).toBeTruthy();
  });

  it('for åtte: to runder, og ingenting om semifinaler', async () => {
    const config = buildKnockoutBallConfig({ bracket: { size: 8, round: 1, ball: 1 } });
    await render(<RulesSection gameMode="mini_cup" modeConfig={config} />);
    expect(screen.getByText(/^Dere spiller to runder på 18 hull/)).toBeTruthy();
    expect(screen.queryByText(/semifinale/)).toBeNull();
  });
});
