// #3042 (Type A): det skjermleseren sier om en rad i sesongtabellen.
import { standingsRowText } from './standingsRowText';

const row = { rank: 2, name: 'Bo', valueLabel: 'Beste 8', value: '69' };

it.each([
  [
    'plass, navn, sum og rundene i rekkefølge',
    { ...row, rounds: [{ label: 'Runde 1', value: '36' }, { label: 'Runde 2', value: null }] },
    'Plass 2, Bo, Beste 8: 69, Runde 1: 36, Runde 2: ikke spilt',
  ],
  [
    'uten plass',
    { ...row, rank: null, name: 'Cato', value: '0', rounds: [{ label: 'Runde 1', value: null }] },
    'Ikke rangert, Cato, Beste 8: 0, Runde 1: ikke spilt',
  ],
  [
    'tallene står som i cellene, og 0 er et tall',
    { ...row, valueLabel: 'Snitt', value: '+1,5', rounds: [{ label: 'Finalen', value: '0' }, { label: 'Runde 2', value: '−3' }] },
    'Plass 2, Bo, Snitt: +1,5, Finalen: 0, Runde 2: −3',
  ],
])('%s', (_name, input, text) => {
  expect(standingsRowText(input)).toBe(text);
});
