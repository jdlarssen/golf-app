// native/app/src/data/recentCourses.ts
// #3097 PR 4: «Sist brukt» på «Hvor og når?» — banene du brukte sist.
//
// **Valget: en lesing under RLS, ikke en ny rute.** Nettets oppslag
// (`lib/wizard/recentCourses.ts`) er to lesinger med brukerens egen klient, så
// RLS avgjør allerede hva det får se: rundene du er med i og rundene du har
// laget. Appen gjør de samme to lesingene med sin egen sesjon og får de samme
// radene. Regelen for hvilke runder som teller og hvordan de blir ett kort per
// bane, er den delte `summariseRecentCourses`. En rute ville gitt det samme
// svaret, men krevd en ny web-deploy før appen kunne vise kortene.
//
// Ett avvik fra nettet, med vilje: dagen og sesongen leses på telefonens klokke,
// ikke Oslos. Hermes mangler ICU-tidssonene, så `osloParts` kan ikke kjøre her.
// For en spiller i Norge er det samme dag.
//
// Best-effort, som på nettet: en feilet lesing gir ingen kort, og steget viser
// søket som for en ny bruker.
import { selectAllRows } from '../../../../lib/supabase/selectAllRows';
import {
  summariseRecentCourses,
  type RecentCourse,
  type RecentGameRow,
} from '../../../../lib/wizard/recentCourseCards';
import { localDay } from '../lib/teeOffChoice';
import { supabase } from '../supabase';

const GAME_COLUMNS = 'id, course_id, status, scheduled_tee_off_at, ended_at, source_game_id';

type PlayedRow = {
  game_id: string;
  withdrawn_at: string | null;
  games: Omit<RecentGameRow, 'withdrawn_at'>;
};

/** Banene du har brukt, én linje per bane, nyest først. Tom liste ved feil. */
export async function fetchRecentCourses(userId: string, now: Date = new Date()): Promise<RecentCourse[]> {
  try {
    const [played, organised] = await Promise.all([
      selectAllRows(
        (from, to) =>
          supabase
            .from('game_players')
            .select(`game_id, withdrawn_at, games!inner(${GAME_COLUMNS})`)
            .eq('user_id', userId)
            .order('game_id')
            .range(from, to)
            .returns<PlayedRow[]>(),
        'recentCourses played',
      ),
      selectAllRows(
        (from, to) =>
          supabase
            .from('games')
            .select(GAME_COLUMNS)
            .eq('created_by', userId)
            .order('id')
            .range(from, to)
            .returns<RecentGameRow[]>(),
        'recentCourses organised',
      ),
    ]);
    const rows: RecentGameRow[] = [
      ...played.map((p) => ({ ...p.games, withdrawn_at: p.withdrawn_at })),
      ...organised,
    ];
    return summariseRecentCourses(rows, localDay(now), localDay);
  } catch (error) {
    console.error('[recentCourses] oppslaget feilet', error);
    return [];
  }
}
