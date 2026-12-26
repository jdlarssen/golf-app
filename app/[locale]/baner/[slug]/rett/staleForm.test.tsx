import { Activity, useState, type ReactElement } from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { findMount } from '@/tests/pageMount';

// The save compares the course with the time the page was drawn (`course_changed`).
// Next keeps the page alive while it is hidden and hands it the new time, so the
// fields must be new as well, or an old course passes as a fresh one.

const { state, Form } = vi.hoisted(() => ({
  state: { slope: 113 },
  // As the real form: the first values stay until the form is mounted again.
  Form: function Stub({ initialData }: { initialData: { teeBoxes: { slope_mens: string }[] } }) {
    const [first] = useState(initialData);
    return <output>{first.teeBoxes.map((t) => t.slope_mens).join(' ')}</output>;
  },
}));

vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
  getTranslations: async () => Object.assign((key: string) => key, { has: () => false }),
}));
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'ola' } } }) },
    from: () => ({ select: () => ({ eq: async () => ({ count: 0, error: null }) }) }),
  }),
}));
vi.mock('@/lib/courses/courseChange', () => ({
  loadCourseForEdit: async () => ({ course: { id: 'c1', updatedAt: '2026-12-01' }, mode: 'direct', isAdmin: false }),
  ownPendingProposal: vi.fn(),
}));
vi.mock('@/lib/courses/courseProposals', () => ({
  loadCourseLayout: async () => ({
    ok: true,
    course: { name: 'Fjordbanen', nineHoles: false, holes: [], teeBoxes: [{ id: 't1', name: 'Gul', slope_mens: state.slope }] },
  }),
}));
vi.mock('@/lib/courses/publicCourses', () => ({ listPublicCourseSlugs: async () => [] }));
vi.mock('@/app/[locale]/admin/courses/CourseForm', () => ({ CourseForm: Form }));
vi.mock('./actions', () => ({ changeCourseAction: vi.fn() }));

import CourseFixPage from './page';

async function mounted(slope: number) {
  state.slope = slope;
  const page = await CourseFixPage({ params: Promise.resolve({ slug: 'fjordbanen' }), searchParams: Promise.resolve({}) });
  return (await findMount(page, Form)) as ReactElement;
}

it('«Rett banen» shows the course as it is now, back on a page Next kept hidden', async () => {
  const before = await mounted(113);
  const after = await mounted(120);
  const { rerender } = render(<Activity mode="visible">{before}</Activity>);
  rerender(<Activity mode="hidden">{before}</Activity>);
  rerender(<Activity mode="hidden">{after}</Activity>);
  rerender(<Activity mode="visible">{after}</Activity>);
  expect(screen.getByRole('status').textContent).toBe('120');
});
