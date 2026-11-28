// native/app/src/data/reports.ts
// #3019: «Rapporter» i appen. Ruta skriver raden som deg og sender e-post til
// alle admin (`app/api/reports/route.ts`, wire-kontrakten står der). Appen
// legger ingenting i sync-køen: uten nett stopper kallet før det går ut, og
// arket sier det.
//
// Grunnene og taket på teksten er nettets (`lib/moderation/reportInput.ts`),
// så de to sidene aldri kan være uenige (felle 4).
import {
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  type ReportReason,
} from '../../../../lib/moderation/reportInput';
import { callWebRoute, type WebApiFailure } from './webApi';

export { REPORT_NOTE_MAX, REPORT_REASONS, type ReportReason };

/** Hva rapporten gjelder. En runde fra påmeldingen kjennes bare på lenka. */
export type ReportTarget =
  | { kind: 'user'; userId: string }
  | { kind: 'game'; gameId: string }
  | { kind: 'game_link'; shortId: string };

export type ReportFailure = WebApiFailure | 'invalid' | 'rate_limited' | 'db_error';

export type ReportResult = { ok: true } | { ok: false; reason: ReportFailure };

function targetBody(target: ReportTarget): Record<string, string> {
  if (target.kind === 'user') return { targetUserId: target.userId };
  if (target.kind === 'game') return { targetGameId: target.gameId };
  return { targetGameShortId: target.shortId };
}

/** Send rapporten. Tom tekst sendes som ingen tekst. Kaster aldri. */
export async function sendReport(input: {
  target: ReportTarget;
  reason: ReportReason;
  note: string;
}): Promise<ReportResult> {
  const note = input.note.trim();
  const call = await callWebRoute('/api/reports', 'POST', {
    ...targetBody(input.target),
    reason: input.reason,
    ...(note === '' ? {} : { note }),
  });
  if (!call.ok) return { ok: false, reason: call.reason };
  if (call.status === 200) return { ok: true };
  if (call.status === 400) return { ok: false, reason: 'invalid' };
  if (call.status === 401) return { ok: false, reason: 'unauthorized' };
  if (call.status === 429) return { ok: false, reason: 'rate_limited' };
  return { ok: false, reason: 'db_error' };
}
