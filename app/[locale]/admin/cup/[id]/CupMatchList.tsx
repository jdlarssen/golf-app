import { getTranslations } from 'next-intl/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { getServerClient } from '@/lib/supabase/server';
import { Card } from '@/components/ui/Card';
import { SmartLink } from '@/components/ui/SmartLink';
import { getRoleContext } from '@/lib/admin/auth';
import { getCupSwapCandidates } from '@/lib/cup/cupSwapCandidates';
import type { CupRound } from '@/lib/cup/cupLive';
import type { CupRoster, CupRosterPlayer } from '@/lib/cup/getCupSnapshot';
import type { CupMatchSummary } from '@/lib/cup/computeCupLeaderboard';
import {
  cupMatchStatusKey,
  cupMatchStatusValues,
  CUP_MATCH_STATUS_MESSAGE_KEY,
} from '@/lib/cup/cupMatchStatusLabel';
import { remainingPartnerName } from '@/lib/cup/cupSoloPartner';
import { withOtherGroup } from '@/lib/cup/otherGroups';
import { isOpenForWithdrawal } from '@/lib/cup/cupWithdrawalOutcome';
import { adminCupMatchHref } from '@/lib/games/nonPlayerGameDoor';
import { SwapMatchPlayer, type SwapPlayerOption } from './SwapMatchPlayer';
import { FourballPlayOnPanel } from './FourballPlayOnPanel';
import { playerName } from '@/lib/names/playerName';

/**
 * Reservene arrangøren kan bytte inn i en ikke-startet match (#1473).
 *
 * Kilden er cupens KANDIDATLISTE pluss dem som alt står på deltakerlista
 * (#3174), samme liste som appen og selve byttet bruker: se
 * `getCupSwapCandidates`.
 *
 * Pending kandidater (venn uten fullført profil) filtreres bort her, akkurat
 * som de er ikke-valgbare i veiviseren. Serveren avviser dem uansett
 * (`profile_incomplete`) — lista er UX, guarden er håndhevelsen.
 */
async function fetchCupSwapCandidateOptions(
  tournamentId: string,
  groupId: string | null,
  unknownLabel: string,
): Promise<{ userId: string; name: string; team?: 1 | 2 }[]> {
  const supabase = await getServerClient();
  const { userId, isAdmin } = await getRoleContext(supabase);
  const candidates = await getCupSwapCandidates(supabase, getAdminClient(), {
    tournamentId,
    groupId,
    userId,
    isAdmin,
    unknownLabel,
  });

  return candidates
    .filter((c) => !c.pending)
    .map((c) => ({ userId: c.id, name: c.displayName, team: c.team }));
}

/**
 * Matches-lista på cup-styringsflata (#1473, trukket ut av `CupManagement` for
 * å holde komponentens cyclomatic complexity nede). Rendrer hvert match-kort
 * med nøytral status, admin/klubb-nedboring og «Bytt spiller»-panelet for
 * ennå ikke startede matcher.
 *
 * Variant-forskjeller: admin borer ned i full game-admin (SmartLink til
 * /admin/games/[id]) mens club-varianten lenker ferdige matcher til kampens
 * leaderboard (#1456) og viser uferdige som rene info-kort.
 */
export async function CupMatchList({
  tournamentId,
  isClub,
  groupId,
  matches,
  rounds,
  roster,
  team1Name,
  team2Name,
  cupActive,
  viewer,
}: {
  tournamentId: string;
  isClub: boolean;
  groupId: string | null;
  matches: CupMatchSummary[];
  rounds: CupRound[];
  roster: CupRoster;
  team1Name: string;
  team2Name: string;
  /**
   * #1814 (E4): fourball-valget finnes bare mens cupen er i gang — samme gate
   * som trekk-lenkene i spillerlista. `setFourballWithdrawalChoice` avviser en
   * cup i utkast eller ferdigspilt (`wrong_status`), så uten dette sto panelet
   * igjen på en signert cup og svarte med en melding om å starte cupen.
   */
  cupActive: boolean;
  /**
   * #2202: the signed-in viewer from the admin route's cup gate. Only a global
   * admin drills into `/admin/games/[id]`; anyone else gets `adminCupMatchHref`.
   * Unset in the club variant, which keeps its own rule.
   */
  viewer?: { id: string; isAdmin: boolean };
}) {
  const t = await getTranslations('cup');
  const unknownLabel = t('manage.unknownPlayer');

  function preferredName(p: CupRosterPlayer): string {
    return playerName(p) ?? unknownLabel;
  }

  // #1473: «Bytt spiller» finnes kun på matcher som ennå ikke er startet, så
  // kandidatlista hentes bare når det faktisk står en slik match på lista.
  const hasScheduledMatch = matches.some((m) => m.status === 'scheduled');
  const swapCandidates = hasScheduledMatch
    ? await fetchCupSwapCandidateOptions(tournamentId, groupId, unknownLabel)
    : [];

  // Navn på alle som allerede står i en match — rosteret dekker dem, også
  // spillere som ikke ligger i `tournament_participants` (eldre cuper der
  // matchene ble generert rett fra pickeren).
  const matchPlayerNames = new Map<string, string>(
    [...roster.team1, ...roster.team2].map((p) => [p.userId, preferredName(p)]),
  );

  /**
   * Valgene for ett match-kort. Bunten (host + avledede, #1441 D3) løses fra
   * snapshotet — arrangøren skal kunne bytte fra hvilket som helst kort i
   * bunten, og reserven må ikke allerede stå i NOEN av buntens matcher.
   */
  function swapOptionsFor(match: CupMatchSummary): {
    outOptions: SwapPlayerOption[];
    inOptions: SwapPlayerOption[];
  } {
    const root = match.sourceGameId ?? match.gameId;
    const bundle = matches.filter(
      (x) => (x.sourceGameId ?? x.gameId) === root,
    );
    const team1Ids = new Set(bundle.flatMap((x) => x.team1UserIds ?? []));
    const idsIn = (list: readonly CupMatchSummary[]) => [
      ...new Set(list.flatMap((x) => [...(x.team1UserIds ?? []), ...(x.team2UserIds ?? [])])),
    ];
    const bundleIds = idsIn(bundle);
    return {
      outOptions: idsIn(bundle.filter((x) => x.neverPlayed !== true)).map((uid) => ({
        userId: uid,
        label: `${matchPlayerNames.get(uid) ?? unknownLabel} (${
          team1Ids.has(uid) ? team1Name : team2Name
        })`,
        team: team1Ids.has(uid) ? 1 : 2,
      })),
      inOptions: withOtherGroup(
        { rounds, roster },
        root,
        swapCandidates.filter((c) => !bundleIds.includes(c.userId)),
      ).map(({ name, ...person }) => ({ ...person, label: name })),
    };
  }

  return (
    <section className="mb-5">
      <div className="mb-2">
        <h2 className="font-sans text-xs font-semibold text-muted">
          {t('manage.matchesHeading')}
        </h2>
      </div>
      {matches.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">
            {t('manage.emptyMatches')}
          </p>
        </Card>
      ) : (
        <ul className="space-y-2">
          {matches.map((m) => {
            // Resultater bor på resultatsiden (#1468) — her kun kampene og en
            // nøytral status. Ferdig match viser «Spilt», ikke poeng. #1502:
            // delt status-label gir «Scorekort levert» når alt er levert.
            // #1488 (K9): `data-status` bærer den språk-uavhengige status-
            // nøkkelen så e2e kan asserte avledet-arven uten norsk copy.
            // #1814: en kamp avgjort ved trekk står fortsatt `scheduled` i
            // DB-en (utfallet lagres aldri) — status-nøkkelen er det eneste
            // som skiller den fra «Ikke startet».
            const statusKey = cupMatchStatusKey({
              status: m.status,
              allScorecardsSubmitted: m.allScorecardsSubmitted ?? false,
              withdrawal: m.withdrawal,
              result: m.result,
            });
            const statusLabel = t(
              CUP_MATCH_STATUS_MESSAGE_KEY[statusKey],
              cupMatchStatusValues(m, {
                nameOf: (uid) => matchPlayerNames.get(uid) ?? unknownLabel,
                team1Name,
                team2Name,
              }),
            );
            const card = (
              <Card>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-sans text-xs font-semibold text-muted">
                      {m.matchLabel ?? t('matchFallback')}
                    </p>
                    <p className="font-serif text-base text-text mt-1">
                      {m.team1PlayerName}{' '}
                      <span className="text-muted">{t('manage.mot')}</span>{' '}
                      {m.team2PlayerName}
                    </p>
                    {/* #1814: uten denne linja ser en fourball med én ball mot
                        to ut som en feil i oppsettet. */}
                    {m.soloPlayOn && (
                      <p className="mt-1 font-sans text-[12px] text-muted">
                        {t('public.matchSoloPlayOn', {
                          partner: m.soloPlayOn.partnerName,
                        })}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <p
                      className="text-xs text-muted"
                      data-testid={`cup-match-status-${m.gameId}`}
                      data-status={statusKey}
                    >
                      {statusLabel}
                    </p>
                  </div>
                </div>
              </Card>
            );
            // Admin borer ned i full game-admin; klubb-varianten lenker
            // FERDIGE matcher til kampens leaderboard (#1456) — ruta er åpen
            // for alle innloggede først etter finish, så uferdige matcher
            // forblir rene info-kort (ellers 404 for klubb-styrere utenfor
            // kampen). #2202: på admin-ruta får en ikke-admin
            // (cup-oppretter, klubb-admin) regelen i adminCupMatchHref.
            const href = isClub
              ? m.status === 'finished'
                ? `/games/${m.gameId}/leaderboard?from=/klubber/${groupId}/cup/${tournamentId}`
                : null
              : adminCupMatchHref({
                  gameId: m.gameId,
                  status: m.status,
                  tournamentId,
                  viewerId: viewer?.id ?? '',
                  viewerIsAdmin: viewer?.isAdmin === true,
                  createdBy: m.createdBy ?? null,
                  playerIds: [...(m.team1UserIds ?? []), ...(m.team2UserIds ?? [])],
                });
            // #1473: bytte-panelet ligger UTENFOR kort-lenken — en knapp inne
            // i en <a> ville navigert i stedet for å åpne panelet.
            // #1814 (E6): et trekk frigjør ingen plass, så en kamp med et
            // registrert trekk får ikke byttet inn noen. Serveren avviser det
            // uansett (`match_has_withdrawal`) — dette skjuler bare knappen.
            const hasWithdrawal = m.withdrawal != null || m.soloPlayOn != null;
            const swap =
              m.status === 'scheduled' && !hasWithdrawal && m.neverPlayed !== true ? swapOptionsFor(m) : null;
            // Fourball-valget: arrangøren kan snu «makkeren spiller alene» helt
            // fram til kampen starter (E4).
            // #1814: uten et registrert valg finnes ingen `soloPlayOn` å lese
            // navnet fra — men valget skal fortsatt tilbys, så navnet utledes.
            const partnerName =
              m.soloPlayOn?.partnerName ??
              remainingPartnerName(m, (uid) => matchPlayerNames.get(uid) ?? unknownLabel);
            const showPlayOn =
              cupActive &&
              m.status === 'scheduled' &&
              isOpenForWithdrawal(m) &&
              m.gameMode === 'fourball_matchplay' &&
              hasWithdrawal &&
              partnerName !== null;
            return (
              <li key={m.gameId}>
                {href ? <SmartLink href={href}>{card}</SmartLink> : card}
                {swap && (
                  <SwapMatchPlayer
                    tournamentId={tournamentId}
                    gameId={m.gameId}
                    outOptions={swap.outOptions}
                    inOptions={swap.inOptions}
                  />
                )}
                {showPlayOn && (
                  <FourballPlayOnPanel
                    tournamentId={tournamentId}
                    gameId={m.gameId}
                    playOn={m.soloPlayOn != null}
                    choicePending={m.playOnChoicePending === true}
                    partnerName={partnerName}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
