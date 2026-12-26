import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { HOLE_CHOICE_FIELD, type HoleRule } from './holeChoice';

/**
 * Whether the posted course has nine holes, for `buildGameInsertPayload` (#3198).
 * «Siste ni» there would be the first nine again, and the form cannot be trusted
 * to have taken it away. Only asked when the save could store the back nine, so
 * every other save costs no read. Throws when the read fails: error ≠ absence.
 */
export async function postedNineHoles(
  supabase: SupabaseClient<Database>,
  formData: FormData,
  rule: HoleRule,
): Promise<boolean> {
  if (rule.kind !== 'choice') return false;
  if ((formData.get(HOLE_CHOICE_FIELD) ?? rule.choice) !== 'back9') return false;
  const courseId = String(formData.get('course_id') ?? '').trim();
  if (courseId === '') return false;

  const { data, error } = await supabase.from('courses').select('nine_holes').eq('id', courseId).maybeSingle();
  if (error) throw error;
  return data?.nine_holes === true;
}
