// native/app/src/components/game/RulesSection.test.tsx
// Type B (#3199, #3174): en ball i et sluttspill for åtte forklares ikke som en runde for fire.
import { render, screen } from '@testing-library/react-native';
import { buildKnockoutBallConfig, buildMiniCupConfig } from '../../../../../lib/games/miniCup';
import { START_HOLE_NOTE } from '../../lib/formatSetupCopy';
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

describe('RulesSection for skins og wolf', () => {
  it.each(['skins', 'wolf'])('%s: ber gruppa starte på hull 1 før runden er i gang', async (gameMode) => {
    const rules = (status: string, startType?: 'shotgun') => (
      <RulesSection gameMode={gameMode} modeConfig={null} status={status} startType={startType} />
    );
    const view = await render(rules('scheduled'));
    expect(screen.getByText(START_HOLE_NOTE)).toBeTruthy();
    await view.rerender(rules('scheduled', 'shotgun'));
    expect(screen.queryByText(START_HOLE_NOTE)).toBeNull();
    await view.rerender(rules('active'));
    expect(screen.queryByText(START_HOLE_NOTE)).toBeNull();
  });
});
