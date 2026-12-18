import { Card } from '@/components/ui/Card';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { fixCourseAction } from './actions';

export type CourseFixedCardStrings = {
  heading: string;
  /** «Fast siden 12. des (Kari L.)», «Fast siden 12. des» or the unfixed text. */
  status: string;
  body: string;
  fixButton: string;
  fixBusy: string;
};

/**
 * «Fast bane» over the course form (#3104 B7). A fixed course says since when
 * and who took it in; an unfixed one says that its creator fixes it, and
 * offers «Ta inn som fast bane». Server component; the strings come from the
 * page.
 */
export function CourseFixedCard({
  courseId,
  fixed,
  strings,
}: {
  courseId: string;
  fixed: boolean;
  strings: CourseFixedCardStrings;
}) {
  return (
    <Card data-testid="course-fixed-card" className="!p-5">
      <h2 className="font-serif text-base font-medium">{strings.heading}</h2>
      <p className="mt-1 text-sm" data-testid="course-fixed-status">
        {strings.status}
      </p>
      <p className="mt-1 text-[13px] text-muted">{strings.body}</p>
      {!fixed && (
        <form action={fixCourseAction.bind(null, courseId)} className="mt-4">
          <SubmitButton variant="outline" pendingLabel={strings.fixBusy} data-testid="fix-course">
            {strings.fixButton}
          </SubmitButton>
        </form>
      )}
    </Card>
  );
}
