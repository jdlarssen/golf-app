// The rule for the bar at the bottom of a screen (#3044): it stands still only while it
// takes a third of the height or less.
import { barStaysFixed } from './FixedBar';

describe('barStaysFixed', () => {
  it('stands still up to a third of the height, and scrolls with the page over that', () => {
    expect(barStaysFixed(200, 600)).toBe(true);
    expect(barStaysFixed(201, 600)).toBe(false);
  });

  it('stands still until the screen is measured', () => {
    expect(barStaysFixed(300, 0)).toBe(true);
  });
});
