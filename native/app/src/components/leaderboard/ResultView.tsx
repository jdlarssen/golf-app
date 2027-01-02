// Native N4 (#1828): motor-resultatet → én visning per resultatform.
//
// Switchen under er uttømmende med en `never`-vakt: får den delte motoren en ny
// `kind`, stopper `tsc` her i stedet for at telefonen viser en tom skjerm.
//
// Ingen sortering her. Motoren har rangert radene; en `sort` til i render-laget
// ville vært en andre og konkurrerende regel for hvem som leder.
import { miniCupT } from '../../lib/miniCupCopy';
import { MiniCupFinished, MiniCupLive } from './MiniCupBoard';
import { MixedRoundBoard } from './MixedRoundBoard';
import { showHolesColumn, teamHolesPlayed } from '../../../../../lib/leaderboard/holesColumn';
import { formatSignedPoints, headlineUnit, pointsHeadline, teamHeadline } from '../../../../../lib/leaderboard/vsPar';
import type { ModeResult } from '../../../../../lib/scoring/modes/types';
import type { Settlement } from '../../../../../lib/scoring/settlement';
import { BOARD_TEXT } from '../../lib/boardCopy';
import { nameLookup, teamLabel } from '../../lib/leaderboardModel';
import { teamDisplayName, type TeamNames } from '../../../../../lib/games/teamNames';
import { fallbackTeamName } from '../../lib/teamDisplay';
import type { PatsomeBoardModel } from '../../lib/patsomeBoard';
import type { OpenerOf } from '../../lib/useBoardSheet';
import type { SoloBoardModel } from '../../lib/soloBoard';
import type { TeamBoardModel } from '../../lib/teamBoard';
import { BingoBangoBongoView } from './BingoBangoBongoView';
import { MatchView } from './MatchView';
import { PatsomeView } from './PatsomeView';
import { NassauBoard } from './NassauBoard';
import { SkinsView } from './PotViews';
import { SettlementCard } from './SettlementCard';
import { SoloBoard } from './SoloBoard';
import { TeamBoard } from './TeamBoard';
import { CalmNote, LeaderTable, type LeaderColumn } from './Table';
import { firstOf, type CardOwnerOf } from './CardRow';
import { WolfView } from './WolfView';

/**
 * Teksten for et format appen ikke kjenner igjen — motoren sendte en `kind`
 * denne app-versjonen aldri har sett, eller adapteren fant ingen `GameMode`.
 *
 * Sier bevisst INGENTING om nettsiden: vi vet ikke om formatet finnes der.
 * Alt vi vet er at appen på telefonen er eldre enn spillet.
 */
export const UNKNOWN_FORMAT_RESULT_MESSAGE = 'Appen kjenner ikke dette formatet ennå. Oppdater appen.';

const RANK: LeaderColumn = { key: 'rank', label: '#', flex: 0.5, numeric: true };
const PLAYER: LeaderColumn = { key: 'name', label: 'Navn', flex: 3 };
const TEAM: LeaderColumn = { key: 'team', label: 'Lag', flex: 3 };
/**
 * Hull spilt. Under runden er den «thru»-informasjonen og står alltid; på
 * sluttresultatet tas den bare med når radene er uenige — regelen bor i
 * `lib/leaderboard/holesColumn.ts` og deles med nettsidens podier (#1892).
 */
const HOLES: LeaderColumn = { key: 'holes', label: BOARD_TEXT.colHoles, numeric: true };
/** #2625: a team strokeplay game ranked on net to par shows the team's to par. */
const VS_PAR: LeaderColumn = { key: 'vsPar', label: BOARD_TEXT.colVsPar, numeric: true };


export function ResultView({
  result,
  status,
  settlement,
  nameOf,
  soloBoard = null,
  teamBoard = null,
  patsomeBoard = null,
  resultInSentence = false,
  viewerUserId = null,
  anyStrokes = false,
  openerOf,
  shortNameOf,
  onOpenCard,
  cardOwnerOf = firstOf,
  teamNames,
}: {
  result: ModeResult;
  status: string;
  /**
   * Pengeoppgjøret (#2221) fra den delte `settlementForResult`, eller null når
   * spillet ikke spiller om penger. Påkrevd, så en visning som glemmer det
   * stopper i `tsc`. Bare de seks veddemålsformatene leser det.
   */
  settlement: Settlement | null;
  nameOf: ReturnType<typeof nameLookup>;
  /**
   * Tavla (#2579) for slagspill og solo stableford, fra `soloBoardFor`. Uten
   * den står tabellen under, som før.
   */
  soloBoard?: SoloBoardModel | null;
  /**
   * Lagtavla (#2579 PR 2) for scramble, lag-stableford, shamble og best ball,
   * fra `teamBoardFor`. Uten den står tabellen under, som før.
   */
  teamBoard?: TeamBoardModel | null;
  /** Patsome-tavla (#2751) fra `patsomeBoardFor`. Uten den står tabellen under. */
  patsomeBoard?: PatsomeBoardModel | null;
  /** Resultatets setning (#2756) sier utfallet i matchplay. */
  resultInSentence?: boolean;
  /** Seeren: egen rad i Skins-stillingen heter «Deg» (#2317), og Nassau-kortene sier «Deg» (#2755). */
  viewerUserId?: string | null;
  /** #3199: om noen har ført et slag. Bare minicupen spør. */
  anyStrokes?: boolean;
  /** #3199: raden til en match åpner den hull for hull. Bare minicupen spør. */
  openerOf?: OpenerOf;
  /** Fornavnet på Nassau-kortene (#2813). Uten den står fullt navn. */
  shortNameOf?: (userId: string) => string;
  /** #3113: raden på tavla og lagtavla åpner kortet til spilleren (avsluttet runde, deltaker). */
  onOpenCard?: (userId: string) => void;
  /** #3113: hvem av spillerne kortet åpner (den første som fortsatt er med). */
  cardOwnerOf?: CardOwnerOf;
  /** #2479: the teams' names (`game.teamNames`). Without them every team is «Lag N». */
  teamNames?: TeamNames;
}) {
  const teamNameOf = (teamNumber: number) => teamDisplayName(teamNames, teamNumber, fallbackTeamName);
  // #3113: hintet på raden som åpner kortet sier fornavnet, som tavla. En rad
  // der ingen er igjen i spillet, åpner ingenting.
  const shortName = shortNameOf ?? nameOf;
  const cardFor = (ids: readonly string[], name: string) => {
    const owner = cardOwnerOf(ids);
    return owner ? { userId: owner, name } : undefined;
  };
  switch (result.kind) {
    case 'solo_strokeplay': {
      if (soloBoard) return <SoloBoard model={soloBoard} onOpenCard={onOpenCard} />;
      // Slagsummen gjelder bare hullene spilleren har ført (#1982): 12 hull
      // rangeres mot 18 uten at noe annet på skjermen sier det.
      const showHoles = showHolesColumn(
        status,
        result.players.map((player) => player.holesPlayed),
      );
      return (
        <LeaderTable
          testID="leaderboard-table"
          onOpenCard={onOpenCard}
          columns={[
            RANK,
            PLAYER,
            { key: 'gross', label: 'Brutto', numeric: true },
            { key: 'net', label: BOARD_TEXT.colNet, numeric: true },
            ...(showHoles ? [HOLES] : []),
          ]}
          rows={result.players.map((player) => ({
            key: player.userId,
            cardTarget: cardFor([player.userId], shortName(player.userId)),
            highlight: player.rank === 1,
            cells: [
              player.rank,
              nameOf(player.userId),
              // Ingen hull spilt: «—» i stedet for 0, ellers leser en spiller
              // som ikke har begynt som runderekord.
              player.holesPlayed === 0 ? '—' : player.totalGrossStrokes,
              player.holesPlayed === 0 ? '—' : player.totalNetStrokes,
              ...(showHoles ? [player.holesPlayed] : []),
            ],
          }))}
        />
      );
    }

    case 'stableford': {
      if (result.variant === 'solo') {
        if (soloBoard) return <SoloBoard model={soloBoard} onOpenCard={onOpenCard} />;
        const showHoles = showHolesColumn(
          status,
          result.players.map((player) => player.holesPlayed),
        );
        return (
          <LeaderTable
            testID="leaderboard-table"
            onOpenCard={onOpenCard}
            columns={[
              RANK,
              PLAYER,
              // #2738: et poengspill viser alltid poengene.
              { key: 'points', label: BOARD_TEXT.colPoints, numeric: true },
              ...(showHoles ? [HOLES] : []),
            ]}
            rows={result.players.map((player) => ({
              key: player.userId,
              cardTarget: cardFor([player.userId], shortName(player.userId)),
              highlight: player.rank === 1,
              cells: [
                player.rank,
                nameOf(player.userId),
                pointsHeadline(player).text,
                ...(showHoles ? [player.holesPlayed] : []),
              ],
            }))}
          />
        );
      }
      if (teamBoard) return <TeamBoard model={teamBoard} onOpenCard={onOpenCard} />;
      return (
        <LeaderTable
          testID="leaderboard-table"
          onOpenCard={onOpenCard}
          columns={[
            RANK,
            TEAM,
            { key: 'points', label: BOARD_TEXT.colPoints, numeric: true },
          ]}
          rows={result.teams.map((team) => ({
            key: String(team.teamNumber),
            highlight: team.rank === 1,
            cardTarget: cardFor(team.playerIds, teamLabel(team.teamNumber, team.playerIds, nameOf, teamNameOf)),
            cells: [
              team.rank,
              teamLabel(team.teamNumber, team.playerIds, nameOf, teamNameOf),
              pointsHeadline(team).text,
            ],
          }))}
        />
      );
    }

    // Ambrose og florida scramble kommer også ut som `texas_scramble`.
    case 'texas_scramble': {
      if (teamBoard) return <TeamBoard model={teamBoard} onOpenCard={onOpenCard} />;
      const showHoles = showHolesColumn(status, result.teams.map(teamHolesPlayed));
      return (
        <LeaderTable
          testID="leaderboard-table"
          onOpenCard={onOpenCard}
          columns={[
            RANK,
            TEAM,
            // Lag-handicapet kommer FRA motoren (`teamHandicap`) — appen har
            // ingen egen kopi av 60/40- eller prosent-formlene.
            { key: 'hcp', label: 'Lag-hcp', numeric: true },
            headlineUnit(result.ranking) === 'toPar' ? VS_PAR : { key: 'net', label: BOARD_TEXT.colNet, numeric: true },
            ...(showHoles ? [HOLES] : []),
          ]}
          rows={result.teams.map((team) => ({
            key: String(team.teamNumber),
            highlight: team.rank === 1,
            cardTarget: cardFor(
              team.members.map((member) => member.userId),
              teamLabel(
                team.teamNumber,
                team.members.map((member) => member.userId),
                nameOf,
                teamNameOf,
              ),
            ),
            cells: [
              team.rank,
              teamLabel(
                team.teamNumber,
                team.members.map((member) => member.userId),
                nameOf,
                teamNameOf,
              ),
              team.teamHandicap,
              teamHeadline(result.ranking, { total: team.totalNet, toPar: team.toPar }).text,
              ...(showHoles ? [teamHolesPlayed(team)] : []),
            ],
          }))}
        />
      );
    }

    case 'best_ball': {
      if (teamBoard) return <TeamBoard model={teamBoard} onOpenCard={onOpenCard} />;
      const showHoles = showHolesColumn(status, result.teams.map(teamHolesPlayed));
      return (
        <LeaderTable
          testID="leaderboard-table"
          onOpenCard={onOpenCard}
          columns={[
            RANK,
            TEAM,
            headlineUnit(result.ranking) === 'toPar' ? VS_PAR : { key: 'net', label: BOARD_TEXT.colNet, numeric: true },
            ...(showHoles ? [HOLES] : []),
          ]}
          rows={result.teams.map((team) => ({
            key: String(team.teamNumber),
            highlight: team.rank === 1,
            cardTarget: cardFor(team.playerIds, teamLabel(team.teamNumber, team.playerIds, nameOf, teamNameOf)),
            cells: [
              team.rank,
              teamLabel(team.teamNumber, team.playerIds, nameOf, teamNameOf),
              teamHeadline(result.ranking, team).text,
              ...(showHoles ? [teamHolesPlayed(team)] : []),
            ],
          }))}
        />
      );
    }

    case 'shamble': {
      if (teamBoard) return <TeamBoard model={teamBoard} onOpenCard={onOpenCard} />;
      const showHoles = showHolesColumn(
        status,
        result.teams.map((team) => team.holesCounted),
      );
      return (
        <LeaderTable
          testID="leaderboard-table"
          onOpenCard={onOpenCard}
          columns={[
            RANK,
            TEAM,
            headlineUnit(result.ranking) === 'toPar' ? VS_PAR : { key: 'total', label: 'Sum', numeric: true },
            ...(showHoles ? [HOLES] : []),
          ]}
          rows={result.teams.map((team) => ({
            key: String(team.teamNumber),
            highlight: team.rank === 1,
            cardTarget: cardFor(team.members, teamLabel(team.teamNumber, team.members, nameOf, teamNameOf)),
            cells: [
              team.rank,
              teamLabel(team.teamNumber, team.members, nameOf, teamNameOf),
              teamHeadline(result.ranking, { total: team.totalScore, toPar: team.toPar }).text,
              ...(showHoles ? [team.holesCounted] : []),
            ],
          }))}
        />
      );
    }

    case 'nines': {
      const showHoles = showHolesColumn(
        status,
        result.players.map((player) => player.holesScored),
      );
      return (
        <>
          <LeaderTable
            testID="leaderboard-table"
            onOpenCard={onOpenCard}
            columns={[
              RANK,
              PLAYER,
              { key: 'points', label: BOARD_TEXT.colPoints, numeric: true },
              ...(showHoles ? [HOLES] : []),
            ]}
            rows={result.players.map((player) => ({
              key: player.userId,
              cardTarget: cardFor([player.userId], shortName(player.userId)),
              highlight: player.rank === 1,
              cells: [
                player.rank,
                nameOf(player.userId),
                player.totalPoints,
                ...(showHoles ? [player.holesScored] : []),
              ],
            }))}
          />
          {settlement ? <SettlementCard settlement={settlement} nameOf={nameOf} /> : null}
        </>
      );
    }

    case 'round_robin':
      return (
        <LeaderTable
          testID="leaderboard-table"
          onOpenCard={onOpenCard}
          columns={[
            RANK,
            PLAYER,
            { key: 'won', label: 'Vunnet', numeric: true },
            { key: 'lost', label: 'Tapt', numeric: true },
          ]}
          rows={result.players.map((player) => ({
            key: player.userId,
            cardTarget: cardFor([player.userId], shortName(player.userId)),
            highlight: player.rank === 1,
            cells: [
              player.rank,
              nameOf(player.userId),
              player.totalHoleWins,
              player.totalHolesLost,
            ],
          }))}
        />
      );

    case 'acey_deucey':
      return (
        <>
          <LeaderTable
            testID="leaderboard-table"
            onOpenCard={onOpenCard}
            columns={[
              RANK,
              PLAYER,
              { key: 'total', label: BOARD_TEXT.colPoints, numeric: true },
              { key: 'aces', label: 'Ess', numeric: true },
            ]}
            rows={result.players.map((player) => ({
              key: player.userId,
              cardTarget: cardFor([player.userId], shortName(player.userId)),
              highlight: player.rank === 1,
              cells: [player.rank, nameOf(player.userId), formatSignedPoints(player.total), player.aces],
            }))}
          />
          {settlement ? <SettlementCard settlement={settlement} nameOf={nameOf} /> : null}
        </>
      );

    case 'skins':
      return (
        <SkinsView
          result={result}
          status={status}
          settlement={settlement}
          nameOf={nameOf}
          viewerUserId={viewerUserId}
          shortNameOf={shortName}
          onOpenCard={onOpenCard}
          cardOwnerOf={cardOwnerOf}
        />
      );

    case 'nassau':
      return (
        <NassauBoard
          result={result}
          status={status}
          settlement={settlement}
          viewerUserId={viewerUserId}
          nameOf={nameOf}
          shortNameOf={shortName}
          onOpenCard={onOpenCard}
          cardOwnerOf={cardOwnerOf}
        />
      );

    case 'singles_matchplay':
      return (
        <MatchView
          side1={{ sideNumber: 1, userIds: [result.sides[0].userId] }}
          side2={{ sideNumber: 2, userIds: [result.sides[1].userId] }}
          holes={result.holes}
          holesUp={result.holesUp}
          holesPlayed={result.holesPlayed}
          result={result.result}
          nameOf={nameOf}
          resultInSentence={resultInSentence}
          onOpenCard={onOpenCard}
          cardOwnerOf={cardOwnerOf}
        />
      );

    case 'fourball_matchplay':
      return (
        <MatchView
          side1={{
            sideNumber: 1,
            userIds: result.sides[0].players.map((player) => player.userId),
          }}
          side2={{
            sideNumber: 2,
            userIds: result.sides[1].players.map((player) => player.userId),
          }}
          holes={result.holes}
          holesUp={result.holesUp}
          holesPlayed={result.holesPlayed}
          result={result.result}
          nameOf={nameOf}
          resultInSentence={resultInSentence}
          onOpenCard={onOpenCard}
          cardOwnerOf={cardOwnerOf}
          teamNames={teamNames}
        />
      );

    // Greensome, chapman og gruesome kommer også ut som `foursomes_matchplay`
    // fra motoren — én visning dekker hele alternate-shot-familien.
    case 'foursomes_matchplay':
      return (
        <MatchView
          side1={{
            sideNumber: 1,
            userIds: result.sides[0].players.map((player) => player.userId),
          }}
          side2={{
            sideNumber: 2,
            userIds: result.sides[1].players.map((player) => player.userId),
          }}
          holes={result.holes}
          holesUp={result.holesUp}
          holesPlayed={result.holesPlayed}
          result={result.result}
          nameOf={nameOf}
          resultInSentence={resultInSentence}
          onOpenCard={onOpenCard}
          cardOwnerOf={cardOwnerOf}
          teamNames={teamNames}
        />
      );

    case 'wolf':
      return (
        <WolfView
          result={result}
          settlement={settlement}
          nameOf={nameOf}
          shortNameOf={shortName}
          onOpenCard={onOpenCard}
          cardOwnerOf={cardOwnerOf}
        />
      );

    case 'bingo_bango_bongo':
      return (
        <BingoBangoBongoView
          result={result}
          settlement={settlement}
          nameOf={nameOf}
          shortNameOf={shortName}
          onOpenCard={onOpenCard}
          cardOwnerOf={cardOwnerOf}
        />
      );

    case 'patsome':
      if (patsomeBoard) return <PatsomeView model={patsomeBoard} onOpenCard={onOpenCard} />;
      return (
        <LeaderTable
          testID="leaderboard-table"
          onOpenCard={onOpenCard}
          columns={[RANK, TEAM, { key: 'points', label: BOARD_TEXT.colPoints, numeric: true }]}
          rows={result.teams.map((team) => ({
            key: String(team.teamNumber),
            highlight: team.rank === 1,
            cardTarget: cardFor(team.playerIds, teamLabel(team.teamNumber, team.playerIds, nameOf, teamNameOf)),
            cells: [team.rank, teamLabel(team.teamNumber, team.playerIds, nameOf, teamNameOf), team.totalPoints],
          }))}
        />
      );

    case 'mini_cup': {
      const text = { t: miniCupT, nameOf: shortName };
      return status === 'finished' ? (
        <MiniCupFinished
          result={result}
          text={text}
          viewerUserId={viewerUserId}
          onOpenCard={onOpenCard}
          openerOf={openerOf}
        />
      ) : (
        <MiniCupLive result={result} text={text} anyStrokes={anyStrokes} openerOf={openerOf} />
      );
    }

    case 'mixed_round':
      return (
        <MixedRoundBoard
          result={result}
          nameOf={shortName}
          finished={status === 'finished'}
          anyStrokes={anyStrokes}
          viewerUserId={viewerUserId}
          onOpenCard={onOpenCard}
        />
      );

    default: {
      // `never`-vakten er kompilefeilen; returen under er fallskjermen. En
      // motor som en dag sender en kind denne app-versjonen ikke kjenner
      // (eldre app, nyere server) skal si fra, ikke rendre ingenting.
      const exhaustive: never = result;
      void exhaustive;
      return (
        <CalmNote
          text={UNKNOWN_FORMAT_RESULT_MESSAGE}
          testID="leaderboard-unknown-format"
        />
      );
    }
  }
}
