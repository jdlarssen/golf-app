import { Activity } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const nav = vi.hoisted(() => ({ bfcacheId: 'visit-0' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ bfcacheId: nav.bfcacheId }) }));

import { useOnReturn } from './useOnReturn';

const onReturn = vi.fn();
function Page({ name = 'board', alsoAfterLink }: { name?: string; alsoAfterLink?: boolean }) {
  useOnReturn(name, onReturn, { alsoAfterLink });
  return null;
}
const shown = (mode: 'visible' | 'hidden', page = <Page />) => <Activity mode={mode}>{page}</Activity>;

let visit = 0;
const newVisit = () => {
  nav.bfcacheId = `visit-${++visit}`;
};

describe('useOnReturn', () => {
  beforeEach(() => {
    onReturn.mockClear();
    newVisit();
  });

  it('stays quiet on the first showing, also with two listeners on the page', () => {
    render(
      <>
        <Page />
        <Page name="other" />
      </>,
    );
    expect(onReturn).not.toHaveBeenCalled();
  });

  it('fires when the back button shows the page Next still keeps', () => {
    const { rerender } = render(shown('visible'));
    rerender(shown('hidden'));
    rerender(shown('visible'));
    expect(onReturn).toHaveBeenCalledTimes(1);
  });

  // Next keeps three pages. Further back the page mounts again, with old data.
  it('fires when the back button shows a page Next has let go of', () => {
    render(<Page />).unmount();
    render(<Page />);
    expect(onReturn).toHaveBeenCalledTimes(1);
  });

  it('stays quiet after a link, which brings fresh data from the server', () => {
    const { rerender } = render(shown('visible'));
    rerender(shown('hidden'));
    newVisit();
    rerender(shown('visible'));
    expect(onReturn).not.toHaveBeenCalled();
  });

  it('fires after a link too when the listener asks for it', () => {
    const page = <Page alsoAfterLink />;
    const { rerender } = render(shown('visible', page));
    expect(onReturn).not.toHaveBeenCalled();
    rerender(shown('hidden', page));
    newVisit();
    rerender(shown('visible', <Page alsoAfterLink />));
    expect(onReturn).toHaveBeenCalledTimes(1);
  });
});
