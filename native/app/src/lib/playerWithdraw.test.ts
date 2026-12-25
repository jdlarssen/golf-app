// #1954 A1: når en spiller kan trekke seg selv i appen. Reglene er webbens
// (`games/[id]/(home)/page.tsx` og `trekk-fra/page.tsx`): før start for alle
// påmeldte utenom cup-kamper, under runden når formatet kjenner frafall.
import { playerWithdrawKind } from './playerWithdraw';

const base = { status: 'scheduled', gameMode: 'stableford', modeConfig: null, tournamentId: null } as const;

describe('playerWithdrawKind', () => {
  it('gir før-start-trekket i et planlagt eller utkast-spill', () => {
    expect(playerWithdrawKind(base, { withdrawnAt: null }, false)).toBe('pre-start');
    expect(playerWithdrawKind({ ...base, status: 'draft' }, { withdrawnAt: null }, true)).toBe(
      'pre-start',
    );
  });

  it('gir det myke trekket i en aktiv runde når formatet kjenner frafall', () => {
    expect(playerWithdrawKind({ ...base, status: 'active' }, { withdrawnAt: null }, false)).toBe(
      'active',
    );
  });

  it('viser ingenting for arrangøren i en aktiv runde: arrangør-seksjonen har knappen', () => {
    expect(playerWithdrawKind({ ...base, status: 'active' }, { withdrawnAt: null }, true)).toBeNull();
  });

  it('viser ingenting når spilleren alt er trukket, ikke er med, eller runden er ferdig', () => {
    expect(playerWithdrawKind(base, { withdrawnAt: '2026-10-18T10:00:00Z' }, false)).toBeNull();
    expect(playerWithdrawKind(base, undefined, false)).toBeNull();
    expect(playerWithdrawKind({ ...base, status: 'finished' }, { withdrawnAt: null }, false)).toBeNull();
  });

  it('før start i en cup-kamp: veien går via cupens egen skjerm, mens cupen går (#2752)', () => {
    const running = { ...base, tournamentId: 'cup-1', cupRunning: true };
    expect(playerWithdrawKind(running, { withdrawnAt: null }, false)).toBe('cup');
    expect(playerWithdrawKind(running, { withdrawnAt: 'nå' }, false)).toBeNull();
    // Kampene står planlagt lenge før cupen er i gang: da er lenka en blindvei.
    expect(playerWithdrawKind({ ...running, cupRunning: false }, { withdrawnAt: null }, false)).toBeNull();
    expect(playerWithdrawKind({ ...base, tournamentId: 'cup-1' }, { withdrawnAt: null }, false)).toBeNull();
  });

  it('viser ingenting under en cuprunde der laget deler ball på noen hull (#3174)', () => {
    const teamBall = [{ from: 1, to: 9, format: 'foursomes_matchplay' }];
    const card = { ...base, status: 'active', gameMode: 'solo_strokeplay' };
    expect(playerWithdrawKind(card, { withdrawnAt: null }, false)).toBe('active');
    expect(
      playerWithdrawKind({ ...card, modeConfig: { team_ball: teamBall } }, { withdrawnAt: null }, false),
    ).toBeNull();
  });

  it('viser ingenting under runden i et format uten frafall', () => {
    expect(
      playerWithdrawKind(
        { ...base, status: 'active', gameMode: 'singles_matchplay' },
        { withdrawnAt: null },
        false,
      ),
    ).toBeNull();
  });

  // #2712 (eieren 31.10): ett forsøk per runde i en simulatorliga, så ingen
  // «Trekk deg» etter at kortet er levert. Før levering og i andre spill som før.
  describe('simulatorliga (#2712)', () => {
    const flight = { ...base, status: 'active', leagueRoundId: 'runde-1', requirePeerApproval: true } as const;
    it('viser ingenting etter levering', () => {
      expect(playerWithdrawKind(flight, { withdrawnAt: null, submittedAt: '2026-10-31T11:22:31Z' }, false)).toBeNull();
    });
    it('viser trekket før levering', () => {
      expect(playerWithdrawKind(flight, { withdrawnAt: null, submittedAt: null }, false)).toBe('active');
    });
    it('vanlig liga og vanlig spill: levert kort endrer ingenting', () => {
      const delivered = { withdrawnAt: null, submittedAt: '2026-10-31T11:22:31Z' };
      expect(playerWithdrawKind({ ...flight, requirePeerApproval: false }, delivered, false)).toBe('active');
      expect(playerWithdrawKind({ ...flight, leagueRoundId: null }, delivered, false)).toBe('active');
    });
  });
});
