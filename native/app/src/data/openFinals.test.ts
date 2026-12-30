// #3199: hva serveren svarer om finalene uten vinner, og at et avslag aldri kaster.
import { fetchOpenFinals } from './openFinals';
import { callWebRoute } from './webApi';

jest.mock('./webApi', () => ({ callWebRoute: jest.fn() }));

it.each([
  ['begge', { ok: true, status: 200, body: { open: ['final', 'bronze'] } }, ['final', 'bronze']],
  ['ingen', { ok: true, status: 200, body: { open: [] } }, []],
  ['bare det appen kjenner', { ok: true, status: 200, body: { open: ['sf1', 'final'] } }, ['final']],
  ['ikke arrangør', { ok: true, status: 404, body: { error: 'not_found' } }, null],
  ['serverfeil', { ok: true, status: 500, body: { error: 'load_failed' } }, null],
  ['uten nett', { ok: false, reason: 'offline' }, null],
])('%s', async (_label, answer, expected) => {
  jest.mocked(callWebRoute).mockResolvedValue(answer as never);
  expect(await fetchOpenFinals('g 1')).toEqual(expected);
  expect(callWebRoute).toHaveBeenCalledWith('/api/games/g%201/open-matches', 'GET');
});
