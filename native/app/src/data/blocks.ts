// native/app/src/data/blocks.ts
// #3019: blokkering i appen (Apple 1.2, Google Plays regel om brukerskapt innhold).
//
// **Skrivingen går rett mot databasen.** RLS i 0259 slipper bare en rad der
// `blocker_id` er deg («user_blocks insert own» / «delete own»), og triggeren
// `user_blocks_end_friendship` fjerner vennskapet og ventende forespørsler begge
// veier. Appen trenger derfor ingen rute for å blokkere eller oppheve.
//
// **Lista går gjennom serveren.** Når blokkeringen har fjernet vennskapet, kan
// `users`-RLS skjule navnet, så `GET /api/blocks` legger navnene til
// (`app/api/blocks/route.ts`, wire-kontrakten står der).
//
// Felle 2: en skriving som traff null rader, er ikke lagret. Begge skrivingene
// leser raden tilbake. Utfallene er typede koder, aldri Postgres-tekst.
import { NoRowsAffectedError, expectAffected } from '../../../../lib/supabase/affectedRows';
import { supabase } from '../supabase';
import { isDeviceOnline } from './syncTriggers';
import { callWebRoute, type WebApiFailure } from './webApi';

/** Raden finnes alt: du har blokkert personen før. */
const UNIQUE_VIOLATION_CODE = '23505';

export type BlockedPerson = {
  userId: string;
  /** Navnet, ellers kallenavnet, ellers `null` (skjermen viser reserveteksten). */
  name: string | null;
  blockedAt: string;
};

export type BlocksLoadResult =
  | { ok: true; blocks: BlockedPerson[] }
  | { ok: false; reason: WebApiFailure | 'load_failed' };

export type BlockWriteFailure = 'offline' | 'not_found' | 'db_error';

export type BlockWriteResult = { ok: true } | { ok: false; reason: BlockWriteFailure };

function asBlockedPerson(raw: unknown): BlockedPerson | null {
  if (raw === null || typeof raw !== 'object') return null;
  const { userId, name, blockedAt } = raw as Record<string, unknown>;
  if (typeof userId !== 'string' || userId === '' || typeof blockedAt !== 'string') return null;
  return { userId, name: typeof name === 'string' && name.trim() !== '' ? name : null, blockedAt };
}

/** De du har blokkert, nyeste først. Kaster aldri. */
export async function fetchBlocks(): Promise<BlocksLoadResult> {
  const call = await callWebRoute('/api/blocks', 'GET');
  if (!call.ok) return { ok: false, reason: call.reason };
  if (call.status === 401) return { ok: false, reason: 'unauthorized' };
  if (call.status !== 200 || !Array.isArray(call.body.blocks)) return { ok: false, reason: 'load_failed' };
  const blocks: BlockedPerson[] = [];
  for (const raw of call.body.blocks) {
    const person = asBlockedPerson(raw);
    if (person) blocks.push(person);
  }
  return { ok: true, blocks };
}

/**
 * Blokker `blockedId`. En blokkering som finnes fra før, regnes som lagret: det
 * spilleren ba om, er sant. Kaster aldri.
 */
export async function blockUser(blockerId: string, blockedId: string): Promise<BlockWriteResult> {
  if (!isDeviceOnline()) return { ok: false, reason: 'offline' };
  try {
    const { data, error } = await supabase
      .from('user_blocks')
      .insert({ blocker_id: blockerId, blocked_id: blockedId })
      .select('blocked_id');
    if (error?.code === UNIQUE_VIOLATION_CODE) return { ok: true };
    if (error) {
      console.error('[blocks] blokkeringen ble ikke lagret', error.code);
      return { ok: false, reason: 'db_error' };
    }
    expectAffected({ data, error: null }, '[blocks] blokker');
    return { ok: true };
  } catch (err) {
    console.error('[blocks] blokkeringen ble ikke lagret', err);
    return { ok: false, reason: err instanceof NoRowsAffectedError ? 'not_found' : 'db_error' };
  }
}

/**
 * Opphev blokkeringen. Null rader betyr at den ikke fantes (opphevet fra en
 * annen telefon): `not_found`, så skjermen henter lista på nytt i stedet for å
 * late som den fjernet noe. Kaster aldri.
 */
export async function unblockUser(blockerId: string, blockedId: string): Promise<BlockWriteResult> {
  if (!isDeviceOnline()) return { ok: false, reason: 'offline' };
  try {
    const result = await supabase
      .from('user_blocks')
      .delete()
      .eq('blocker_id', blockerId)
      .eq('blocked_id', blockedId)
      .select('blocked_id');
    expectAffected(result, '[blocks] opphev');
    return { ok: true };
  } catch (err) {
    if (err instanceof NoRowsAffectedError) return { ok: false, reason: 'not_found' };
    console.error('[blocks] opphevingen ble ikke lagret', err);
    return { ok: false, reason: 'db_error' };
  }
}
