import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import en from '@/messages/en.json';
import { COURSE_FORM_IDLE, courseFormErrorMessages } from '@/lib/courses/courseFormState';
import { CourseForm } from './CourseForm';

// The unit setup renders Norwegian; this file renders the form in English.
vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>();
  return {
    ...actual,
    useLocale: () => 'en',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- as vitest.setup.ts: the namespace is any string
    useTranslations: (namespace: string) => actual.createTranslator<any, any>({ locale: 'en', messages: en, namespace }),
  };
});
vi.mock('@/lib/courses/similarCourses', () => ({ findSimilarCourses: vi.fn(async () => []) }));

// #3199: the sentence under the field was Norwegian for an English reader.
it('an unusual tee length is said in English', () => {
  const { container } = render(
    <CourseForm
      errorMessages={courseFormErrorMessages((code) => code, 'fallback')}
      action={async () => COURSE_FORM_IDLE}
      submitLabel="Save"
    />,
  );
  const set = (name: string, value: string) =>
    fireEvent.change(container.querySelector(`input[name="${name}"]`)!, { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: 'Yellow' }));
  set('tee_0_slope_mens', '113');
  set('tee_0_cr_mens', '70.0');
  fireEvent.click(screen.getByRole('button', { name: '+ Add length per tee' }));
  set('tee_0_length_meters', '4500');
  expect(screen.getByText("Unusually short for a Norwegian men's tee (5300–6600 m).")).toBeInTheDocument();
});
