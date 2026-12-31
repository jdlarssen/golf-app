import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { FlightProgressList } from './FlightProgressList';

/** Type C: the hole and the bar agree. The numbers are `flightProgress`'s, tested there. */
it.each([
  ['from hole 1', 11, 11, 'hull 11 av 18'],
  ['from hole 10, on hole 2 (#3174)', 2, 11, 'hull 2 · 11 av 18'],
])('a group %s', async (_what, maxHole, position, text) => {
  render(
    await FlightProgressList({
      groups: [
        {
          name: 'Flight 1',
          label: { kind: 'flight', n: 1 },
          userIds: ['a'],
          holeCount: 18,
          maxHole,
          position,
          played: position,
          allSubmitted: false,
          startType: 'first_tee',
        },
      ],
    }),
  );
  expect(screen.getByTestId('pult-flight-row')).toHaveTextContent(text);
});
