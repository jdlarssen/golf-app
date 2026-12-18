import { useTranslations } from 'next-intl';
import { proposeReason } from '@/lib/courses/courseAccess';
import type { CourseEditMode } from '@/lib/courses/courseAccess';

/**
 * The heading and line on «Rett banen» (#3104 B5). A proposal says «Banen er
 * fast» only when the course is fixed; on a course someone else typed in that is
 * not fixed, it says so (tillegg 1). «Noen andre», not «en annen spiller»: an
 * admin's new course is not fixed either.
 */
export function CourseFixHeading({
  mode,
  course,
}: {
  mode: CourseEditMode;
  course: { name: string; fixedAt: string | null };
}) {
  const t = useTranslations('courseForm');
  return (
    <div>
      <h1 className="font-serif text-[28px] font-medium leading-[normal]" data-testid="course-fix-heading" data-mode={mode}>
        {mode === 'direct' ? t('rett.directHeading') : t('rett.proposeHeading')}
      </h1>
      <p className="mt-0.5 font-sans text-[13px] leading-[normal] text-muted" data-testid="course-fix-subtitle">
        {mode === 'direct'
          ? t('rett.directSubtitle', { name: course.name })
          : proposeReason(course) === 'fixed'
            ? t('rett.proposeSubtitle')
            : t('rett.proposeSubtitleNotYours')}
      </p>
    </div>
  );
}
