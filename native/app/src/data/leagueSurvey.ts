// native/app/src/data/leagueSurvey.ts
// #3044: spørreskjemaet til ligaens deltakere, via ruta nettets side deler
// kjerne med. Serveren sier om skjemaet er åpent, besvart eller stengt, og hvem
// du er leser den av tokenet. Svarene går aldri i sync-køen og lagres aldri på
// telefonen: uten nett stopper kallet, og skjermen beholder dem.
//
// WIRE (`app/api/liga/[id]/sporreskjema/route.ts`):
//   GET  200 { leagueName, state, closesAt } · 401 · 404 · 500
//   POST { answers } 200 { ok: true } · 400 { error: 'invalid' | 'required_missing' } · 401 · 404
//        409 { error: 'already_answered' | 'closed' } · 500
//   POST …/vist 200 { open: boolean } · 401 · 404 · 500  (`vist/route.ts`)
import type { AppLeagueSurvey } from '../../../../lib/league/appLeagueView';
import type { SurveyAnswers } from '../../../../lib/league/survey';
import type { LeagueLoadFailure } from './league';
import { callWebRoute, type WebApiFailure } from './webApi';

export type LeagueSurveyPage = AppLeagueSurvey & { leagueName: string };

export type LeagueSurveyResult = { ok: true; survey: LeagueSurveyPage } | { ok: false; reason: LeagueLoadFailure };

/** Hvorfor svarene ikke ble lagret. Etter `closed` og `not_participant` hjelper ikke et nytt forsøk. */
export type LeagueSurveySendFailure = WebApiFailure | 'save_failed' | 'closed' | 'not_participant';

/**
 * Hva som skjedde med svarene. `alreadyAnswered`: et tidligere svar gjelder, og
 * dette ble ikke lagret. Det kom fra nettet, eller fra et forsøk som nådde
 * fram uten at svaret tilbake gjorde det.
 */
export type LeagueSurveySendResult =
  | { ok: true; alreadyAnswered: boolean }
  | { ok: false; reason: LeagueSurveySendFailure };

const STATES: Record<AppLeagueSurvey['state'], true> = { open: true, answered: true, closed: true };

const route = (leagueId: string) => `/api/liga/${encodeURIComponent(leagueId)}/sporreskjema`;

export async function fetchLeagueSurvey(leagueId: string): Promise<LeagueSurveyResult> {
  const call = await callWebRoute(route(leagueId), 'GET');
  if (!call.ok) return call;
  if (call.status === 401) return { ok: false, reason: 'unauthorized' };
  if (call.status === 404) return { ok: false, reason: 'not_found' };
  const { leagueName, state, closesAt } = call.body as Partial<LeagueSurveyPage>;
  return call.status === 200 &&
    typeof leagueName === 'string' &&
    typeof closesAt === 'string' &&
    state !== undefined &&
    Object.hasOwn(STATES, state)
    ? { ok: true, survey: { leagueName, state, closesAt } }
    : { ok: false, reason: 'load_failed' };
}

export async function sendLeagueSurvey(leagueId: string, answers: SurveyAnswers): Promise<LeagueSurveySendResult> {
  const call = await callWebRoute(route(leagueId), 'POST', { answers });
  if (!call.ok) return call;
  const alreadyAnswered = call.status === 409 && call.body.error === 'already_answered';
  if (call.status === 200 || alreadyAnswered) return { ok: true, alreadyAnswered };
  if (call.status === 409 && call.body.error === 'closed') return { ok: false, reason: 'closed' };
  if (call.status === 404) return { ok: false, reason: 'not_participant' };
  return { ok: false, reason: call.status === 401 ? 'unauthorized' : 'save_failed' };
}

/**
 * Hjem spør før skjemaet åpner seg selv. Serveren sier `true` én gang per
 * spiller og liga. Feiler kallet, eller er det uten nett, står Hjem som før.
 */
export async function claimSurveyOpening(leagueId: string): Promise<boolean> {
  const call = await callWebRoute(`${route(leagueId)}/vist`, 'POST');
  return call.ok && call.status === 200 && call.body.open === true;
}
