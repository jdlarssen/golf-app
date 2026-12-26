import { Activity, useState, type ReactElement } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { findMount, readsByTable } from '@/tests/pageMount';

// Next keeps the page alive while it is hidden, and an approved proposal lands on
// the page while the form is open. The form is mounted with a key of the stored
// course, so it never saves an older course over the new one.

type Data = { name: string; holes: { par_mens: string }[]; teeBoxes: { slope_mens: string }[] };
const { state, Form } = vi.hoisted(() => ({
  state: { client: null as unknown },
  // As the real form: the first values stay until the form is mounted again.
  Form: function Stub({ initialData }: { initialData: Data }) {
    const [first] = useState(initialData);
    return (
      <output>
        {[first.name, ...first.holes.map((h) => h.par_mens), ...first.teeBoxes.map((t) => t.slope_mens)].join(' ')}
      </output>
    );
  },
}));

vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
  getTranslations: async () => Object.assign((key: string) => key, { has: () => false }),
}));
vi.mock('@/lib/admin/auth', () => ({ requireAdmin: async () => ({ userId: 'admin' }) }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => state.client }));
vi.mock('../../CourseForm', () => ({ CourseForm: Form }));
vi.mock('./actions', () => ({ updateCourse: vi.fn() }));
vi.mock('./CourseFixedCard', () => ({ CourseFixedCard: () => null }));
vi.mock('./PendingProposalsSection', () => ({ PendingProposalsSection: () => null }));
vi.mock('./ArchivedTeesSection', () => ({ ArchivedTeesSection: () => null }));

import EditCoursePage from './page';

const tee = (id: string, slope_mens: number) => ({ id, name: 'Gul', color: null, length_meters: 5400, slope_mens });

async function mounted({ name = 'Fjordbanen', par = 4, tees = [tee('t1', 113), tee('t2', 125)] } = {}) {
  state.client = readsByTable((table, columns) => {
    if (table === 'courses') {
      return { id: 'c1', name, nine_holes: false, created_at: '2026-01-01', updated_at: '2026-01-01', fixed_at: null };
    }
    if (table === 'course_holes') {
      return [{ hole_number: 1, par_mens: par, par_ladies: par, par_juniors: par, stroke_index: 1 }];
    }
    return table === 'tee_boxes' && columns.includes('slope_mens') ? tees : [];
  });
  const page = await EditCoursePage({ params: Promise.resolve({ id: 'c1' }), searchParams: Promise.resolve({}) });
  return (await findMount(page, Form, 'EditCourseFormBody')) as ReactElement;
}

describe('the course form', () => {
  it.each([
    ['a new name', { name: 'Skogbanen' }, 'Skogbanen 4 113 125'],
    ['a new par', { par: 5 }, 'Fjordbanen 5 113 125'],
    ['a new slope', { tees: [tee('t1', 120), tee('t2', 125)] }, 'Fjordbanen 4 120 125'],
    ['the same tees in another order', { tees: [tee('t2', 125), tee('t1', 113)] }, 'Fjordbanen 4 113 125'],
  ])('back to the page after %s', async (_what, change, shown) => {
    const before = await mounted();
    const after = await mounted(change);
    const { rerender } = render(<Activity mode="visible">{before}</Activity>);
    rerender(<Activity mode="hidden">{before}</Activity>);
    rerender(<Activity mode="hidden">{after}</Activity>);
    rerender(<Activity mode="visible">{after}</Activity>);
    expect(screen.getByRole('status').textContent).toBe(shown);
  });
});
