import { expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => (key: string) => key }));

import { LastRoundCard } from './LastRoundCard';

// The wizard leaves the air under the step's title to this card. jsdom has no layout: the
// class is the rule. Measured with the real CSS in Chromium.
it('no last round: no card, and the tiles still do not touch the title', async () => {
  const { container } = render(await LastRoundCard({ offer: Promise.resolve(null), teeOffDefault: '2027-01-02T09:00' }));
  expect(container).toHaveTextContent('');
  expect(container.firstElementChild).toHaveClass('pt-4');
});
