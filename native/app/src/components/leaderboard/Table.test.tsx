// #3044: tallkolonnene i tabellen er smale, så tekst uten tak brekker eller kuttes.
import { render, screen } from '@testing-library/react-native';
import { textsAbove } from '../../test/textCaps';
import { RESULT_BOX_TEXT_CAP, RESULT_TEXT_CAP } from './resultTextCap';
import { LeaderTable } from './Table';

it('hodet og tallene har tak, og navnet litt mer rom', async () => {
  await render(
    <LeaderTable
      columns={[
        { key: 'name', label: 'Spiller', flex: 3 },
        { key: 'points', label: 'Poeng' },
      ]}
      testID="leaderboard-table"
      rows={[{ key: 'a', cells: ['Marte Lie', '36'] }]}
    />,
  );
  expect(textsAbove('leaderboard-table', RESULT_TEXT_CAP)).toEqual([]);
  expect(screen.getByText('36', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(RESULT_BOX_TEXT_CAP);
  expect(screen.getByText('Marte Lie', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(RESULT_TEXT_CAP);
});
