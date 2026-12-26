'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { safeInternalPath } from '@/lib/url/safeInternalPath';
import { parseProfileInput, type ProfileInputError } from '@/lib/users/profileInput';
import { recomputeCourseHandicapForUser } from '@/lib/games/recomputeCourseHandicap';
import { expectAffected, expectOne } from '@/lib/supabase/affectedRows';
import { textGuardError, type TextGuardError } from '@/lib/moderation/textGuardError';

/**
 * What the profile form gets back when a save is refused: the code for the
 * message. The form keeps what was typed (audit 2026-11-20); before, a refusal
 * redirected to `?error=` and the form refilled from the stored row.
 */
export type ProfileFormState = { error: ProfileSaveError | null };
type ProfileSaveError = ProfileInputError | TextGuardError | 'unknown';

export async function updateProfile(
  _prev: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const locale = await getLocale();
  // Optional ?next=-redirect target. Validation in safeInternalPath rejects
  // anything that isn't a same-origin path (open-redirect vern).
  const nextSafe = safeInternalPath(formData.get('next'));

  // Selve regelen bor i `lib/users/profileInput.ts` — den deles nå med ruta
  // native-appen kaller (#1906), så begge dørene godtar og avviser NØYAKTIG
  // det samme (AGENTS trap 4: én regel, ett hjem). Denne actionen oversetter
  // bare feilkoden tilbake til skjemaet, som viser meldingen.
  //
  // Hcp-feltet sender en positiv magnitude + et plus-flagg (spilleren slipper
  // å taste fortegn på mobil). Plusshandicap lagres internt negativt.
  //
  // `level` sendes videre som `null` når feltet mangler helt — parseren
  // defaulter da til «normal», mens et felt som ER sendt tomt fortsatt er en
  // valideringsfeil.
  const levelEntry = formData.get('level');
  const parsed = parseProfileInput({
    name: String(formData.get('name') ?? ''),
    nickname: String(formData.get('nickname') ?? ''),
    hcpIndex: String(formData.get('hcp_index') ?? ''),
    hcpPlus: formData.get('hcp_plus') === 'on',
    gender: String(formData.get('gender') ?? ''),
    level: levelEntry === null ? null : String(levelEntry),
  });
  if (!parsed.ok) {
    return { error: parsed.error };
  }
  const { name, nickname, hcpIndex: hcpParsed, gender, level } = parsed.value;

  // «Månedsbrev og spørreskjema på e-post» (#202, #3044) har sin egen bryter (toggleProductUpdates under,
  // raden i «App»), ikke dette skjemaet — så updateProfile rører ikke
  // product_updates_unsubscribed_at.
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect({ href: '/login', locale });
  }

  // Defence-in-depth: if a user somehow reaches /profile without
  // profile_completed_at set (e.g. the Karl-case from 2026-05-13's deploy
  // window where /profile was hit before the new onboarding gate was live),
  // stamp it here so they don't get stuck as "Venter" in the player picker.
  // For already-onboarded users this just bumps the timestamp to the latest
  // edit, which is fine — the field's role is "has the user ever completed
  // onboarding," not "when did they first onboard."
  // Bump handicap_updated_at on every save — even when hcp_index didn't
  // change, the player has been through the form and endorsed the value. The
  // form lets an unchanged save through when the handicap is stale, as
  // «Handicapet stemmer» (audit 2026-11-20); before, an unchanged form could
  // not be sent, so this path never ran from the profile.
  // Drives the stale-handicap prompt in the scheduled-game waiting room
  // (see lib/handicap/staleness.ts).
  const now = new Date().toISOString();
  try {
    expectOne(
      await supabase
        .from('users')
        .update({
          name,
          nickname,
          hcp_index: hcpParsed,
          handicap_updated_at: now,
          profile_completed_at: now,
          // Omit `gender` entirely when the form submitted it empty, so an
          // already-set value on the row is preserved rather than nulled.
          ...(gender !== undefined ? { gender } : {}),
          level,
        })
        .eq('id', user.id)
        // #2207: `id` only. A bare `.select()` asks for every column back
        // (select=*), and users.email/friend_code are not readable through
        // the user's own session — every save would fail. expectOne only
        // needs the row count.
        .select('id'),
      'updateProfile',
    );
  } catch (err) {
    // Catches both DB errors (Error) and silent 0-row writes (NoRowsAffectedError)
    // — trap #2 from AGENTS.md. The form shows the message rather than a raw 500.
    if (err instanceof Error) {
      // #3019: the word filter or the 60-character cap (0259) said no.
      const guard = textGuardError(err);
      if (guard) return { error: guard };
      console.error('[updateProfile] save failed', err);
      return { error: 'unknown' };
    }
    throw err; // rethrow unexpected non-Error throws (should never happen)
  }

  // Samme recompute som `completeProfile` (#1176) — retting av handicapet MENS
  // en runde er i gang må skrive om de frosne banehandicapene, ellers spilles
  // resten av runden på den gamle verdien. Dette hullet traff Ryder Cup 2026:
  // en spiller rettet et glemt plusshandicap-fortegn her, spillene beholdt den
  // gamle CH-en, og han fikk fem slag for mye i tre aktive kamper.
  // Best-effort: en feilet recompute må aldri blokkere profil-lagringen.
  try {
    await recomputeCourseHandicapForUser(user.id, hcpParsed);
  } catch (err) {
    console.error('[updateProfile] course-handicap recompute threw', err);
  }

  // Empties what the browser's «back» reads, so the form gets the new values.
  revalidatePath('/profile');
  redirect({ href: nextSafe ?? '/profile?profile=updated', locale });
}

/**
 * Skru «Månedsbrev og spørreskjema på e-post» på eller av: e-postene fra #202 og
 * #3044, som begge leser denne kolonnen. Selve spørreskjemaet kan ingen velge bort
 * (eieren, 25.12.2026): varselet og kortet på ligasiden leser den aldri. Bryteren står på
 * Profil under «App», ved siden av push-varslene (#2263, eiersvar 16); før det
 * sto den nederst i Innboks (#401, #1799). Den hører ikke til profil-skjemaet,
 * så `updateProfile` rører fortsatt ikke kolonnen. `null` = på (default),
 * timestamp = av-meldt da.
 *
 * Skrivingen verifiseres med `expectAffected` (AGENTS.md trap 2): PostgREST
 * returnerer `error == null` for en UPDATE som traff 0 rader, så uten
 * `.select('id')` + radtelling ville en RLS-nekt se ut som suksess og
 * bryteren bli stående av mens samtykket i DB-en var uendret (#1394). Et
 * samtykke-signal må være til å stole på, så vi svelger ingen 0-rads-skriving.
 */
export async function toggleProductUpdates(
  optIn: boolean,
): Promise<{ ok: boolean }> {
  const userId = await getProxyVerifiedUserId();
  if (!userId) return { ok: false };
  const supabase = await getServerClient();
  try {
    expectAffected(
      await supabase
        .from('users')
        .update({
          product_updates_unsubscribed_at: optIn
            ? null
            : new Date().toISOString(),
        })
        .eq('id', userId)
        .select('id'),
      'toggleProductUpdates',
    );
  } catch (err) {
    // Vi kaster ikke videre til klienten, men rapporterer ok=false så
    // bryteren ruller tilbake.
    console.error('[profile] toggleProductUpdates failed', err);
    return { ok: false };
  }
  revalidatePath('/profile');
  return { ok: true };
}

/**
 * Lagre svaret på spørsmålet om AI-tekster (#2561), fra kortet på Hjem og
 * bryteren på Profil. Regelen (navnet går bare til språkmodellen med «ja») bor i
 * `lib/ai/consent.ts`; dette er nettets eneste skriving til `ai_consents`.
 *
 * Brukerklienten, så RLS gjelder: spilleren kan bare sette inn og endre sin
 * egen rad. `answered_at` settes av databasen. Upsert på `user_id` med raden
 * lest tilbake (`expectAffected`, AGENTS.md trap 2): et svar som ikke ble
 * lagret, skal aldri se lagret ut.
 */
export async function setAiConsent(
  granted: boolean,
): Promise<{ ok: boolean }> {
  const userId = await getProxyVerifiedUserId();
  if (!userId) return { ok: false };
  const supabase = await getServerClient();
  try {
    expectAffected(
      await supabase
        .from('ai_consents')
        .upsert({ user_id: userId, granted }, { onConflict: 'user_id' })
        .select('user_id'),
      'setAiConsent',
    );
  } catch (err) {
    console.error('[profile] setAiConsent failed', err);
    return { ok: false };
  }
  // Profil reads the answer on the server; a later visit must not show the
  // one from before the answer on Home (or the other way round).
  revalidatePath('/profile');
  revalidatePath('/');
  return { ok: true };
}
