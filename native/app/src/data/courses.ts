// native/app/src/data/courses.ts
// #3101: «Lagt inn av deg» i Klubbhuset: banene du har lagt inn, med hull, par og
// tee-er. `courses`, `course_holes` og `tee_boxes` er åpne for lesing (RLS
// `using (true)`), så dette er en vanlig lesing som den innloggede.
//
// Hull og par telles som `similar_courses` gjør det (0222): antall hull og summen
// av herre-par. Arkiverte tee-er telles ikke, som i veiviseren (`fetchCourses`).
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
  course_holes: { par_mens: number }[] | null;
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
    .select('id, name, course_holes(par_mens), tee_boxes(archived_at)')
    .eq('created_by', userId)
    .order('name', { ascending: true })
    .returns<OwnCourseRow[]>();

  if (error) throw new Error(`fetchOwnCourses: ${error.message}`);

  return (data ?? []).map((course) => {
    const holes = course.course_holes ?? [];
    return {
      id: course.id,
      name: course.name,
      holeCount: holes.length,
      par: holes.reduce((sum, hole) => sum + hole.par_mens, 0),
      teeCount: (course.tee_boxes ?? []).filter((tee) => tee.archived_at === null).length,
    };
  });
}
