import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { TeeOffWeather } from './TeeOffWeather';
import { BasicsSection } from './BasicsSection';
import { useGameFormState } from '../useGameFormState';
import type { CourseOption } from '../GameForm';
import type { WeatherStep } from '@/lib/weather/forecastAt';

// Type B (#2464): the weather line under the clock on «Hvor og når?».
const { loadCourseWeather } = vi.hoisted(() => ({ loadCourseWeather: vi.fn() }));
vi.mock('../weatherActions', () => ({ loadCourseWeather }));

const STEPS: WeatherStep[] = [
  { time: '2026-12-21T09:00:00Z', symbolCode: 'lightrain', tempC: 2.6, precipMm: 0.24, periodHours: 1 },
  { time: '2026-12-21T10:00:00Z', symbolCode: 'cloudy', tempC: 3.1, precipMm: 0, periodHours: 1 },
  { time: '2026-12-24T06:00:00Z', symbolCode: 'heavyrain', tempC: -0.3, precipMm: 2.44, periodHours: 6 },
];

beforeEach(() => {
  loadCourseWeather.mockReset();
});

describe('TeeOffWeather', () => {
  it('shows the symbol with its spoken text, the temperature, the rain and the credit', async () => {
    loadCourseWeather.mockResolvedValue({ steps: STEPS });
    render(<TeeOffWeather courseId="course-1" teeOffIso="2026-12-21T09:30:00Z" />);

    const line = await screen.findByTestId('tee-off-weather');
    expect(screen.getByRole('img', { name: 'Lett regn' })).toBeInTheDocument();
    expect(line).toHaveTextContent('3°');
    expect(line).toHaveTextContent('0,2 mm');
    expect(line.querySelectorAll('.tabular-nums')).toHaveLength(2);

    const credit = screen.getByTestId('tee-off-weather-credit');
    expect(credit).toHaveAttribute('href', 'https://www.yr.no/');
    expect(credit).toHaveAttribute('target', '_blank');
    expect(credit).toHaveTextContent('Meteorologisk institutt');
    expect(credit.className).toContain('min-h-11');
    expect(loadCourseWeather).toHaveBeenCalledWith('course-1');
  });

  it('marks the rain of a 6-hour step, and shows 0 degrees, never minus zero', async () => {
    loadCourseWeather.mockResolvedValue({ steps: STEPS });
    render(<TeeOffWeather courseId="course-1" teeOffIso="2026-12-24T09:00:00Z" />);
    const line = await screen.findByTestId('tee-off-weather');
    expect(line).toHaveTextContent('0°');
    expect(line).not.toHaveTextContent('-0');
    expect(line).toHaveTextContent('2,4 mm på 6 t');
    expect(screen.getByRole('img', { name: 'Kraftig regn' })).toBeInTheDocument();
  });

  it('shows nothing when the server has no weather for the course', async () => {
    loadCourseWeather.mockResolvedValue(null);
    render(<TeeOffWeather courseId="course-1" teeOffIso="2026-12-21T09:30:00Z" />);
    await waitFor(() => expect(loadCourseWeather).toHaveBeenCalled());
    expect(screen.queryByTestId('tee-off-weather')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows nothing when the call fails', async () => {
    loadCourseWeather.mockRejectedValue(new Error('offline'));
    render(<TeeOffWeather courseId="course-1" teeOffIso="2026-12-21T09:30:00Z" />);
    await waitFor(() => expect(loadCourseWeather).toHaveBeenCalled());
    expect(screen.queryByTestId('tee-off-weather')).not.toBeInTheDocument();
  });

  it('shows nothing for a day past the forecast', async () => {
    loadCourseWeather.mockResolvedValue({ steps: STEPS });
    render(<TeeOffWeather courseId="course-1" teeOffIso="2027-01-04T09:00:00Z" />);
    await waitFor(() => expect(loadCourseWeather).toHaveBeenCalled());
    expect(screen.queryByTestId('tee-off-weather')).not.toBeInTheDocument();
  });

  it('asks again when the course changes, not when the time changes', async () => {
    loadCourseWeather.mockResolvedValue({ steps: STEPS });
    const { rerender } = render(<TeeOffWeather courseId="course-1" teeOffIso="2026-12-21T09:30:00Z" />);
    await screen.findByTestId('tee-off-weather');
    rerender(<TeeOffWeather courseId="course-1" teeOffIso="2026-12-21T10:30:00Z" />);
    expect(await screen.findByRole('img', { name: 'Skyet' })).toBeInTheDocument();
    expect(loadCourseWeather).toHaveBeenCalledTimes(1);

    rerender(<TeeOffWeather courseId="course-2" teeOffIso="2026-12-21T10:30:00Z" />);
    await waitFor(() => expect(loadCourseWeather).toHaveBeenCalledTimes(2));
    expect(loadCourseWeather).toHaveBeenLastCalledWith('course-2');
  });
});

const COURSES: CourseOption[] = [
  {
    id: 'course-1',
    name: 'Stiklestad GK',
    tee_boxes: [{ id: 'tee-1', name: 'Gul', has_mens: true, has_ladies: true, has_juniors: false }],
  },
];

function Basics({ courseId, now }: { courseId: string; now: boolean }) {
  const state = useGameFormState({
    players: [],
    courses: COURSES,
    initialValues: { course_id: courseId, scheduled_tee_off_at: '2026-12-21T10:30', timezone: 'Europe/Oslo' },
  });
  return (
    <BasicsSection state={{ ...state, teeOffNow: now }} courses={COURSES} recentCourses={[]} teeOffNow="2026-12-20T14:00" />
  );
}

describe('BasicsSection — the weather line (#2464)', () => {
  it('stands under the clock when a course and a time are chosen', async () => {
    loadCourseWeather.mockResolvedValue({ steps: STEPS });
    render(<Basics courseId="course-1" now={false} />);
    const line = await screen.findByTestId('tee-off-weather');
    const zone = screen.getByTestId('tee-off-zone-label');
    expect(zone.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('is not there when «Nå» is chosen', () => {
    loadCourseWeather.mockResolvedValue({ steps: STEPS });
    render(<Basics courseId="course-1" now />);
    expect(screen.queryByTestId('tee-off-weather')).not.toBeInTheDocument();
    expect(loadCourseWeather).not.toHaveBeenCalled();
  });

  it('is not there without a course', () => {
    render(<Basics courseId="" now={false} />);
    expect(screen.queryByTestId('tee-off-weather')).not.toBeInTheDocument();
    expect(loadCourseWeather).not.toHaveBeenCalled();
  });
});
