// native/app/src/data/courses.ts
// #3101: «Lagt inn av deg» i Klubbhuset: banene du har lagt inn, med hull, par og
// tee-er. `courses`, `course_holes` og `tee_boxes` er åpne for lesing (RLS
// `using (true)`), så dette er en vanlig lesing som den innloggede.
//
// Hull og par er herre-par summert over hullene. En 9-hullsbane har 18 rader (hull
// 10–18 er de samme hullene spilt en gang til), så den telles som 9 hull med par for
// 1–9, som tegningen («9 hull · par 35»). Arkiverte tee-er telles ikke, som i
// veiviseren (`fetchCourses`).
import { supabase } from '../supabase';

export type OwnCourse = {
  id: string;
  name: string;
  holeCount: number;
  par: number;
  teeCount: number;
};

type OwnCourseRow = {
  id: string;
  name: string;
  nine_holes: boolean;
  course_holes: { hole_number: number; par_mens: number }[] | null;
  tee_boxes: { archived_at: string | null }[] | null;
};

/**
 * Banene `userId` har lagt inn (`courses.created_by`), sortert på navn.
 *
 * @throws {Error} når spørringen feiler.
 */
export async function fetchOwnCourses(userId: string): Promise<OwnCourse[]> {
  const { data, error } = await supabase
    .from('courses')
    .select('id, name, nine_holes, course_holes(hole_number, par_mens), tee_boxes(archived_at)')
    .eq('created_by', userId)
    .order('name', { ascending: true })
    .returns<OwnCourseRow[]>();

  if (error) throw new Error(`fetchOwnCourses: ${error.message}`);

  return (data ?? []).map((course) => {
    const holes = (course.course_holes ?? []).filter((hole) => !course.nine_holes || hole.hole_number <= 9);
    return {
      id: course.id,
      name: course.name,
      holeCount: holes.length,
      par: holes.reduce((sum, hole) => sum + hole.par_mens, 0),
      teeCount: (course.tee_boxes ?? []).filter((tee) => tee.archived_at === null).length,
    };
  });
}
