import { describe, expect, it } from 'vitest';
import { sameNameHint } from './sameName';

describe('sameNameHint', () => {
  it('a name that is there already: asks for a last name', () => {
    expect(sameNameHint('Ola', ['Kari', 'Ola'])).toEqual({ key: 'sameName', name: 'Ola' });
  });

  it('capitals and spaces make no difference, and the name is said as it was typed', () => {
    expect(sameNameHint('  ola ', ['OLA'])).toEqual({ key: 'sameName', name: 'ola' });
    expect(sameNameHint('Ola  Nordmann', ['ola nordmann'])).toEqual({ key: 'sameFullName', name: 'Ola Nordmann' });
  });

  it('a name with a last name already: asks for something else', () => {
    expect(sameNameHint('Ola Nordmann', ['Ola Nordmann'])?.key).toBe('sameFullName');
  });

  it('the lists tell «Ola» and «Ola Nordmann» apart, so nothing is said', () => {
    expect(sameNameHint('Ola', ['Ola Nordmann'])).toBeNull();
    expect(sameNameHint('Ola Hansen', ['Ola', 'Ola Nordmann'])).toBeNull();
  });

  it('an empty field or a player without a name is not a match', () => {
    expect(sameNameHint('', ['Ola', null, ''])).toBeNull();
    expect(sameNameHint('   ', [null, ' '])).toBeNull();
  });
});
