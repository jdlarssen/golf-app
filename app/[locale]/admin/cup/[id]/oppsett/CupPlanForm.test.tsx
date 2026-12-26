import { Activity, type ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/cup/planActions', () => ({ saveCupPlan: vi.fn() }));

import { saveCupPlan } from '@/lib/cup/planActions';
import { CupPlanForm } from './CupPlanForm';

// Next keeps the page alive while it is hidden, with what the form held.

const COURSES = [
  { id: 'c1', name: 'Fjordbanen', teeBoxes: [{ id: 't1', name: 'Gul' }] },
  { id: 'c2', name: 'Skogbanen', teeBoxes: [{ id: 't2', name: 'Rød' }] },
];
const INITIAL: ComponentProps<typeof CupPlanForm>['initial'] = {
  courseId: 'c1',
  teeBoxId: 't1',
  teeOffLocal: '',
  presetId: 'klassisk',
  customSessions: [],
  strategy: 'handicap',
  bestBallAllowancePct: 85,
};
const NEW = { ...INITIAL, courseId: 'c2', teeBoxId: 't2' };
const form = (initial: typeof INITIAL, updatedAt: string | null = null) => (
  <CupPlanForm tournamentId="cup" courses={COURSES} initial={initial} updatedAt={updatedAt} scheduledMatchCount={2} />
);
const course = () => screen.getByTestId<HTMLSelectElement>('cup-plan-course').value;

describe('CupPlanForm', () => {
  it('back after the setup was changed: the form has the new course', () => {
    const page = (mode: 'visible' | 'hidden', initial: typeof INITIAL) => <Activity mode={mode}>{form(initial)}</Activity>;
    const { rerender } = render(page('visible', INITIAL));
    rerender(page('hidden', INITIAL));
    rerender(page('hidden', NEW));
    rerender(page('visible', NEW));
    expect(course()).toBe('c2');
  });

  it('another organiser saved first: the message stands over the new setup', async () => {
    vi.mocked(saveCupPlan).mockResolvedValue({ error: 'plan_changed' });
    const { container, rerender } = render(form(INITIAL, 'before'));
    fireEvent.click(screen.getByTestId('cup-plan-strategy-random'));
    fireEvent.submit(container.querySelector('form')!);
    const message = /Oppsettet er endret etter at du åpnet siden/;
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(vi.mocked(saveCupPlan).mock.lastCall![0].get('seen_updated_at')).toBe('before');
    rerender(form(NEW, 'after'));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(course()).toBe('c2');
    fireEvent.submit(container.querySelector('form')!);
    expect(vi.mocked(saveCupPlan).mock.lastCall![0].get('seen_updated_at')).toBe('after');
  });

  it('the other save changed nothing: the fields show what is saved, as the message says', async () => {
    vi.mocked(saveCupPlan).mockResolvedValue({ error: 'plan_changed' });
    const { container, rerender } = render(form(INITIAL, 'before'));
    fireEvent.change(screen.getByTestId('cup-plan-course'), { target: { value: 'c2' } });
    fireEvent.submit(container.querySelector('form')!);
    const message = /Her er det nye oppsettet/;
    expect(await screen.findByText(message)).toBeInTheDocument();
    rerender(form(INITIAL, 'after'));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(course()).toBe('c1');
  });

  it('the setup is saved, but not the matches: the message stands over the saved setup', async () => {
    vi.mocked(saveCupPlan).mockResolvedValue({ error: 'plan_matches_not_updated' });
    const { container, rerender } = render(form(INITIAL));
    fireEvent.change(screen.getByTestId('cup-plan-course'), { target: { value: 'c2' } });
    fireEvent.change(screen.getByTestId('cup-plan-tee'), { target: { value: 't2' } });
    fireEvent.submit(container.querySelector('form')!);
    const message = /Oppsettet er lagret, men matchene fikk det ikke med seg/;
    expect(await screen.findByText(message)).toBeInTheDocument();
    rerender(form(NEW));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(course()).toBe('c2');
  });
});
