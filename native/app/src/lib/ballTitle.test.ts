// #3199: Type A, navnet på en ball over to linjer.
import { ballGameName } from '../../../../lib/knockout/roundPlan';
import { ballTitle } from './ballTitle';

const ROUND1 = { size: 8, round: 1, ball: 1 } as const;
const title = (name: string, width = 181, fontScale = 1) =>
  ballTitle(ballGameName(name, 1, 1), ROUND1, width, fontScale);

it('et kort navn står helt, og «ball A» brytes aldri', () => {
  expect(title('Helgecupen')).toBe('Helgecupen, runde 1, ball\u00A0A');
});

it('et langt navn kortes, aldri runden og ballen', () => {
  expect(title('Sommeravslutningen på Bjørkli')).toBe('Sommeravslutningen…, runde 1, ball\u00A0A');
  expect(title('Sommeravslutningen på Bjørkli', 254)).toBe('Sommeravslutningen på Bjørkli, runde 1, ball\u00A0A');
  expect(title('Sommeravslutningen på Bjørkli', 181, 3)).toMatch(/^Som….*runde 1, ball\u00A0A$/);
});

it('en ball med et eget navn står som arrangøren skrev den', () => {
  expect(ballTitle('Gutta på søndag', ROUND1, 181, 1)).toBe('Gutta på søndag');
});
