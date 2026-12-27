// #3199: sluttspillet for åtte og seksten, via rutene under `/api/sluttspill`.
//
// Serveren leser hele sluttspillet og avgjør hvem som får se det og endre det.
// Appen viser svaret og regner ingenting selv.
//
// **Wire-kontrakten** er `lib/knockout/wire.ts` og `roundPlan.ts`, delt med rutene.
// Utfallene er typede koder, aldri bruker-tekst (`lib/knockoutCopy.ts` har ordene).
import type { KnockoutRequest, RoundPlan } from '../../../../lib/knockout/roundPlan';
import type { KnockoutSize } from '../../../../lib/knockout/setup';
import type { KnockoutView } from '../../../../lib/knockout/view';
import type { AwardMatchRequest, KnockoutResponse, MyKnockout } from '../../../../lib/knockout/wire';
import { supabase } from '../supabase';
import { callWebRoute, type WebApiCall, type WebApiFailure } from './webApi';

const PATH = '/api/sluttspill';
const pathTo = (id: string, action = '') => `${PATH}/${encodeURIComponent(id)}${action}`;
/** Serveren lager alle ballene i ett kall, og bruker inntil 60 s på det. */
const ROUND_TIMEOUT_MS = 60_000;

/** Serverens ord for avslaget, eller hvorfor kallet ikke nådde fram. */
export type KnockoutFailure = WebApiFailure | (string & {});

const wordOf = (call: Extract<WebApiCall, { ok: true }>, fallback: string): KnockoutFailure =>
  call.status !== 200 && typeof call.body.error === 'string' ? call.body.error : fallback;

/**
 * Sluttspillene som spilles nå, og hvor mange et nytt kan ha. Feiler lesingen, er
 * begge tomme: Hjem viser ingen rad, og veiviseren tilbyr bare fire.
 */
export async function fetchMyKnockouts(): Promise<{
  ok: boolean;
  knockouts: MyKnockout[];
  sizes: readonly KnockoutSize[];
}> {
  const call = await callWebRoute(PATH, 'GET');
  const body = call.ok && call.status === 200 ? call.body : {};
  return Array.isArray(body.knockouts) && Array.isArray(body.sizes)
    ? { ok: true, knockouts: body.knockouts as MyKnockout[], sizes: body.sizes as KnockoutSize[] }
    : { ok: false, knockouts: [], sizes: [] };
}

export type KnockoutRead = ({ ok: true } & KnockoutResponse) | { ok: false; reason: KnockoutFailure };

export async function fetchKnockout(id: string): Promise<KnockoutRead> {
  const call = await callWebRoute(pathTo(id), 'GET');
  if (!call.ok) return call;
  const knockout = call.body.knockout as KnockoutView | undefined;
  return call.status === 200 && Array.isArray(knockout?.balls)
    ? { ok: true, knockout, canManage: call.body.canManage === true }
    : { ok: false, reason: wordOf(call, 'load_failed') };
}

export type AwardMatchAnswer = { ok: true; resultUpdated: boolean } | { ok: false; reason: KnockoutFailure };

/** Arrangøren sier hvem som går videre i en match uten vinner. */
export async function awardMatch(id: string, choice: AwardMatchRequest): Promise<AwardMatchAnswer> {
  const call = await callWebRoute(pathTo(id, '/award'), 'POST', choice, { timeoutMs: ROUND_TIMEOUT_MS });
  if (!call.ok) return call;
  return typeof call.body.resultUpdated === 'boolean'
    ? { ok: true, resultUpdated: call.body.resultUpdated }
    : { ok: false, reason: wordOf(call, 'save_failed') };
}

/** Sluttspillet en ball hører til. `null` også når det ikke lot seg lese: da står det ingen lenke. */
export async function fetchKnockoutIdOf(gameId: string): Promise<string | null> {
  const { data } = await supabase.from('knockout_balls').select('knockout_id').eq('game_id', gameId).maybeSingle();
  return data?.knockout_id ?? null;
}

/** Banen og teen en ball spilte på, til forslaget for neste runde. `null`: arrangøren velger selv. */
export async function fetchBallCourse(gameId: string): Promise<{ courseId: string | null; teeBoxId: string | null } | null> {
  const { data } = await supabase.from('games').select('course_id, tee_box_id').eq('id', gameId).maybeSingle();
  return data && { courseId: data.course_id, teeBoxId: data.tee_box_id };
}

/** Hvem og hvilke baller et avslag gjelder. */
type RoundRefused = { ok: false; reason: KnockoutFailure; userIds: string[]; balls: number[] };

const refused = (call: WebApiCall): RoundRefused => {
  if (!call.ok) return { ...call, userIds: [], balls: [] };
  const { userIds, balls } = call.body;
  return {
    ok: false,
    reason: wordOf(call, 'save_failed'),
    userIds: Array.isArray(userIds) ? (userIds as string[]) : [],
    balls: Array.isArray(balls) ? (balls as number[]) : [],
  };
};

export type CreateKnockoutAnswer = { ok: true; id: string } | RoundRefused;

/** Id-en lages på telefonen, så det samme kallet en gang til etter et tapt svar gir samme sluttspill. */
export async function createKnockout(request: Omit<KnockoutRequest, 'size'>): Promise<CreateKnockoutAnswer> {
  const call = await callWebRoute(PATH, 'POST', request, { timeoutMs: ROUND_TIMEOUT_MS });
  return call.ok && call.status === 200 && typeof call.body.id === 'string' ? { ok: true, id: call.body.id } : refused(call);
}

export type SetUpRound2Answer =
  /** Arrangøren avgjør matchene i ballene som bare har gjester. */
  | { ok: true; guestOnlyBalls: number[] }
  | RoundRefused;

/** Det samme kallet en gang til etter et tapt svar gir samme runde, ikke en ny. */
export async function setUpRound2(id: string, plan: RoundPlan): Promise<SetUpRound2Answer> {
  const call = await callWebRoute(pathTo(id, '/next-round'), 'POST', plan, { timeoutMs: ROUND_TIMEOUT_MS });
  return call.ok && call.status === 200 && Array.isArray(call.body.guestOnlyBalls)
    ? { ok: true, guestOnlyBalls: call.body.guestOnlyBalls as number[] }
    : refused(call);
}
