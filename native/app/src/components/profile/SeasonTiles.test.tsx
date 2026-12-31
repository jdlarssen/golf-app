// K8-5 (#3042): the labels under the season tiles (type B, props).
//
// What the tiles say comes ready-made from `computeProfileSeason` and
// `profileCopy`. This test answers one layout question: with the largest text on a
// 375 pt screen «beste runde» ended in «beste ru…». Jest has no text layout, so
// it locks the props that make the label shrink to fit instead of being cut.
import { render, screen } from '@testing-library/react-native';
import type { ProfileSeason } from '../../../../../lib/stats/profileSeason';
import { SeasonTiles } from './SeasonTiles';

const SEASON: ProfileSeason = { rounds: 4, bestRound: 36, wins: 0 };

it('hver etikett står på én linje og krymper heller enn å bli klippet', async () => {
  await render(<SeasonTiles year={2026} season={SEASON} />);

  expect(screen.getByTestId('season-tile-best-label')).toHaveTextContent('beste runde');
  for (const id of ['rounds', 'best', 'wins']) {
    const label = screen.getByTestId(`season-tile-${id}-label`);
    expect(label.props.numberOfLines).toBe(1);
    expect(label.props.adjustsFontSizeToFit).toBe(true);
    // #3044: «104» er 49,2 bredt, og flisa er 81 inni på en liten iPhone.
    expect(49.2 * screen.getByTestId(`season-tile-${id}-value`).props.maxFontSizeMultiplier).toBeLessThanOrEqual(81);
  }
});
