import { describe, expect, it } from 'vitest';
import { sameNameHint } from './sameName';

const people = (...names: (string | null)[]) => names.map((name, i) => ({ id: `p${i}`, name }));

describe('sameNameHint', () => {
  it('a name that is there already: asks for a last name', () => {
    expect(sameNameHint('Ola', people('Kari', 'Ola'))).toEqual({ key: 'sameName', name: 'Ola' });
  });

  it('capitals and spaces make no difference, and the name is said as it was typed', () => {
    expect(sameNameHint('  ola ', people('OLA'))).toEqual({ key: 'sameName', name: 'ola' });
    expect(sameNameHint('Ola  Nordmann', people('ola nordmann'))).toEqual({ key: 'sameFullName', name: 'Ola Nordmann' });
  });

  it('a name with a last name already: asks for something else', () => {
    expect(sameNameHint('Ola Nordmann', people('Ola Nordmann'))?.key).toBe('sameFullName');
  });

  it('the lists tell «Ola» and «Ola Nordmann» apart, so nothing is said', () => {
    expect(sameNameHint('Ola', people('Ola Nordmann'))).toBeNull();
    expect(sameNameHint('Ola Hansen', people('Ola', 'Ola Nordmann'))).toBeNull();
  });

  it('an empty field or a player without a name is not a match', () => {
    expect(sameNameHint('', people('Ola', null, ''))).toBeNull();
    expect(sameNameHint('   ', people(null, ' '))).toBeNull();
  });

  it('the guest this form has sent already is not a match, and another with the name is', () => {
    expect(sameNameHint('Ola', people('Kari', 'Ola'), ['p1'])).toBeNull();
    expect(sameNameHint('Ola', people('Ola', 'Ola'), ['p1'])?.key).toBe('sameName');
  });
});
