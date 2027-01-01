// native/app/src/data/cupManage.ts
// #2752: «Styr cupen», trekket og byttet, via rutene.
//
// Fila er med vilje tynn. Reglene bor i kjernene på serveren (`withdrawalCore.ts`,
// `swapCupMatchPlayerCore.ts`), de samme nettet bruker. Appen sender hvem og hva,
// og leser en kode. Alt her krever nett: uten nett kommer `offline` tilbake, og
// skjermene sier det.
//
// **Wire-kontrakten** (rutene og denne fila endres i samme PR) står i rutene under
// `app/api/cup/[id]/`, og typene i `lib/cup/appCupManageView.ts`.
import type {
  AppCupManageView,
  AppCupSwapCandidates,
  AppCupWithdrawalView,
} from '../../../../lib/cup/appCupManageView';
import type { CupSideReports, CupSideReportsResult } from '../../../../lib/cup/cupSideReports';
import { supabase } from '../supabase';
import { callWebRoute } from './webApi';

const base = (cupId: string) => `/api/cup/${encodeURIComponent(cupId)}`;
const match = (cupId: string, gameId: string) =>
  `${base(cupId)}/matches/${encodeURIComponent(gameId)}`;

/** En kode: appens egen tilstand, eller `error` fra ruta. */
export type CupManageFailure = string;

export type CupActionResult =
  | { ok: true; partial?: boolean; alreadyFinished?: boolean; linksOff?: number }
  | { ok: false; reason: CupManageFailure };

function loadFailure(status: number, body: unknown): CupManageFailure {
  if (status === 401) return 'unauthorized';
  if (status === 404) return 'not_found';
  const error = (body as { error?: unknown } | null)?.error;
  if (typeof error === 'string') return error;
  return status === 403 ? 'not_manager' : 'load_failed';
}

async function read<T>(path: string, isValid: (view: Partial<T>) => boolean) {
  const call = await callWebRoute(path, 'GET');
  if (!call.ok) return { ok: false as const, reason: call.reason as CupManageFailure };
  if (call.status !== 200) {
    return { ok: false as const, reason: loadFailure(call.status, call.body) };
  }
  const view = call.body as Partial<T>;
  // En 200 uten det skjermen skal tegne, er ikke noe å tegne.
  return isValid(view)
    ? { ok: true as const, view: view as T }
    : { ok: false as const, reason: 'load_failed' };
}

async function post(
  path: string,
  body: Record<string, unknown>,
  options?: { timeoutMs: number },
): Promise<CupActionResult> {
  const call = await callWebRoute(path, 'POST', body, options);
  if (!call.ok) return { ok: false, reason: call.reason };
  if (call.status !== 200) return { ok: false, reason: loadFailure(call.status, call.body) };
  const answer = call.body as { partial?: unknown; alreadyFinished?: unknown; linksOff?: unknown } | null;
  return {
    ok: true,
    partial: answer?.partial === true,
    ...(answer?.alreadyFinished === true ? { alreadyFinished: true } : {}),
    ...(typeof answer?.linksOff === 'number' ? { linksOff: answer.linksOff } : {}),
  };
}

/**
 * #3174: går runden alt, starter serveren matchen før den svarer, og prøver på nytt
 * når databasen ikke svarer. Samme tak som «Start runden nå» (`startGame.ts`).
 */
const STARTS_MATCHES = { timeoutMs: 60_000 };

/**
 * Er cupen i gang? Spillets side spør for å vite om «Trekk meg fra cupen» har noe
 * å føre til. En feil, eller en cup RLS skjuler, svarer nei: lenka står ikke.
 */
export async function fetchCupIsRunning(cupId: string): Promise<boolean> {
  const { data, error } = await supabase.from('tournaments').select('status').eq('id', cupId).maybeSingle();
  return !error && data?.status === 'active';
}

/**
 * Det kampene har meldt inn (#2283, V3). En tjener som ikke har det ennå, sender
 * ikke feltet, og da er det `null`: skjermen tegner ingen bokser, og
 * registreringen virker som før. Alt som ikke ser ut som rapporten, regnes på
 * samme måte, så en endret form på tjeneren aldri velter skjermen.
 */
function readSideReports(value: unknown): CupSideReportsResult {
  if (value === 'failed') return 'failed';
  const reports = value as Partial<CupSideReports> | null | undefined;
  return reports && Array.isArray(reports.slots) && Array.isArray(reports.gir)
    ? (reports as CupSideReports)
    : null;
}

export async function fetchCupManage(cupId: string) {
  const result = await read<AppCupManageView>(`${base(cupId)}/manage`, (view) =>
    Boolean(
      view.id &&
        Array.isArray(view.players) &&
        Array.isArray(view.matches) &&
        Array.isArray(view.sideAwards) &&
        view.finish,
    ),
  );
  if (!result.ok) return result;
  return {
    ok: true as const,
    view: { ...result.view, sideReports: readSideReports(result.view.sideReports) },
  };
}

/** Uten `userId`: spillerens eget trekk. */
export function fetchCupWithdrawal(cupId: string, userId?: string) {
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  return read<AppCupWithdrawalView>(`${base(cupId)}/withdrawal${query}`, (view) =>
    Boolean(view.cup && view.player && Array.isArray(view.matches)),
  );
}

export function withdrawCupPlayer(
  cupId: string,
  userId: string,
  choices: { playOnGameIds: string[]; offeredGameIds: string[] },
) {
  return post(`${base(cupId)}/withdraw`, { userId, ...choices });
}

export function withdrawSelfFromCup(cupId: string) {
  return post(`${base(cupId)}/withdraw-self`, {});
}

export function undoCupWithdrawal(cupId: string, userId: string) {
  return post(`${base(cupId)}/withdraw/undo`, { userId }, STARTS_MATCHES);
}

export function setCupPlayOn(cupId: string, gameId: string, playOn: boolean) {
  return post(`${match(cupId, gameId)}/play-on`, { playOn }, STARTS_MATCHES);
}

export function fetchCupSwapCandidates(cupId: string, gameId: string) {
  return read<AppCupSwapCandidates>(`${match(cupId, gameId)}/swap-candidates`, (view) =>
    Boolean(view.gameId && Array.isArray(view.out) && Array.isArray(view.in)),
  );
}

export function swapCupPlayer(cupId: string, gameId: string, outUserId: string, inUserId: string) {
  return post(`${match(cupId, gameId)}/swap`, { outUserId, inUserId });
}

/** `allowMissing` er «Avslutt likevel». Peer-godkjenningen slakkes aldri. */
export function finishCup(cupId: string, allowMissing: boolean) {
  return post(`${base(cupId)}/finish`, { allowMissing });
}

export function finishCupMatch(cupId: string, gameId: string, allowMissing: boolean) {
  return post(`${match(cupId, gameId)}/finish`, { allowMissing });
}

/** `null` er «Ingen kvalifiserte». */
export function registerSideAwardWinner(cupId: string, awardId: string, winnerUserId: string | null) {
  return post(`${base(cupId)}/side-awards/${encodeURIComponent(awardId)}/winner`, { winnerUserId });
}

export function registerGirCounts(cupId: string, awardId: string, team1Count: number, team2Count: number) {
  return post(`${base(cupId)}/side-awards/${encodeURIComponent(awardId)}/gir`, { team1Count, team2Count });
}
