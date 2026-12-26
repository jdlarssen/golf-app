import { describe, expect, it } from 'vitest';
import { roundPosition } from './roundPosition';

describe('roundPosition', () => {
  it('keeps 2 decimals, about 1 km', () => {
    expect(roundPosition({ lat: 63.81649, lng: 11.40512 })).toEqual({ lat: 63.82, lng: 11.41 });
  });

  it('rounds negative coordinates too', () => {
    expect(roundPosition({ lat: -33.8688, lng: -70.6483 })).toEqual({ lat: -33.87, lng: -70.65 });
  });

  it('gives the same answer when the app and the server both round', () => {
    const once = roundPosition({ lat: 59.99501, lng: 11.40499 });
    expect(roundPosition(once)).toEqual(once);
  });
});
