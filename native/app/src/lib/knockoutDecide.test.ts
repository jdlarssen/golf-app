// #3199: teksten på «Avgjør matchen» (Type A): hva som mangler, og hva hvert valg fører til.
import { BALL_A, BALL_B, knockoutFixture, ROUND_1, type FixtureBall } from '../test/knockoutFixtures';
import { matchToDecide } from './knockoutDecide';

const nameOf = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);
const decide = (balls: FixtureBall[], gameId: string, matchId: string, over: Parameters<typeof knockoutFixture>[0] | object = {}) =>
  matchToDecide(knockoutFixture({ balls, ...over }), gameId, matchId, nameOf);
const thenOf = (page: ReturnType<typeof decide>) => page!.options.map((o) => o.then);

describe('matchToDecide', () => {
  it('en kvartfinale uten slag', () => {
    const page = decide([ROUND_1[0], { ...ROUND_1[1], status: 'active' }], 'r1-2', 'sf2');
    expect(page).toMatchObject({
      about: 'Kvartfinale · runde 1, ball B',
      standing: 'Ingen hull har slag fra begge ennå.',
      question: 'Hvem går videre?',
      winnerUserId: null,
      note: 'Matchen får merket «Avgjort av arrangøren». Du kan endre valget til runde 2 er satt opp.',
    });
    expect(page!.options.map((o) => o.name)).toEqual(['Finn', 'Geir']);
    expect(thenOf(page)).toEqual([
      'Finn spiller semifinalen på hull 10–18. Geir spiller plasskampen.',
      'Geir spiller semifinalen på hull 10–18. Finn spiller plasskampen.',
    ]);
  });

  it('har bare den ene ført, står det ikke at ingen har ført', () => {
    const page = decide([ROUND_1[0], { ...ROUND_1[1], status: 'active', holes: { finn: 9 } }], 'r1-2', 'sf2');
    expect(page!.standing).toBe('Ingen hull har slag fra begge ennå.');
  });

  it('en semifinale og en plasskamp i runde 1 for åtte', () => {
    const balls: FixtureBall[] = [ROUND_1[0], { ...ROUND_1[1], status: 'active', holes: { eva: 18, finn: 13, hanne: 18, geir: 9 } }];
    const semifinal = decide(balls, 'r1-2', 'final');
    expect(semifinal!.standing).toBe('Hull 14, 15, 16, 17 og 18 mangler slag. Eva leder med 4\u00A0hull.');
    expect(thenOf(semifinal)[0]).toBe('Eva spiller finalen i runde 2. Finn spiller bronsefinalen.');
    expect(thenOf(decide(balls, 'r1-2', 'bronze'))[0]).toBe('Hanne spiller om 5. plass i runde 2. Geir spiller om 7. plass.');
  });

  it('bare de fire beste: den andre er ferdig', () => {
    const balls: FixtureBall[] = [ROUND_1[0], { ...ROUND_1[1], status: 'active', holes: 9 }];
    expect(thenOf(decide(balls, 'r1-2', 'bronze', { round2For: 'top_four' }))[0]).toBe('Hanne og Geir er ferdige og deler 5. plass.');
  });

  it('runde 2 for åtte gir plassen', () => {
    const page = decide(
      [
        { ...ROUND_1[0], locked: ['anna', 'bo', 'cato', 'dina'] },
        { ...ROUND_1[1], locked: ['eva', 'finn', 'geir', 'hanne'] },
        { round: 2, ball: 2, players: ['cato', 'geir', 'dina', 'hanne'], holes: { cato: 18, geir: 18, dina: 15, hanne: 15 } },
      ],
      'r2-2',
      'bronze',
    );
    expect(page).toMatchObject({
      about: 'Om 7. plass · runde 2, ball 2',
      standing: 'Hull 16, 17 og 18 mangler slag. Det er likt.',
      question: 'Hvem vinner matchen?',
      note: 'Matchen får merket «Avgjort av arrangøren». Du kan endre valget senere.',
    });
    expect(thenOf(page)[0]).toBe('Dina får 7. plass. Hanne får 8. plass.');
  });

  it('seksten: den som vinner kvartfinalen, spiller semifinale, og den andre om plass 5–8', () => {
    const balls: FixtureBall[] = [
      { round: 1, ball: 1, players: BALL_A, status: 'active', holes: 9 },
      { round: 1, ball: 2, players: BALL_B, status: 'scheduled' },
    ];
    expect(thenOf(decide(balls, 'r1-1', 'final', { size: 16 }))[0]).toBe('Anna spiller semifinale i runde 2. Bo spiller om plass 5–8.');
    expect(thenOf(decide(balls, 'r1-1', 'bronze', { size: 16 }))[0]).toBe('Dina spiller om plass 9–12 i runde 2. Cato spiller om plass 13–16.');
    expect(thenOf(decide(balls, 'r1-1', 'bronze', { size: 16, round2For: 'top_four' }))[0]).toBe(
      'Dina er ferdig og deler 9. plass. Cato er ferdig og deler 13. plass.',
    );
    expect(thenOf(decide(balls, 'r1-1', 'final', { size: 16, round2For: 'top_four' }))[0]).toBe(
      'Anna spiller semifinale i runde 2. Bo er ferdig og deler 5. plass.',
    );
  });

  it('et valg som er tatt, og en match arrangøren ikke kan avgjøre', () => {
    const chosen: FixtureBall[] = [ROUND_1[0], { ...ROUND_1[1], holes: { hanne: 0 }, awarded: [{ match: 'sf1', seat: 2 }] }];
    expect(decide(chosen, 'r1-2', 'sf1')).toMatchObject({ winnerUserId: 'hanne' });
    expect(decide(ROUND_1, 'r1-2', 'sf1')).toBeNull();
    expect(decide(ROUND_1, 'r1-2', 'finnes ikke')).toBeNull();
    expect(decide([ROUND_1[0], { ...ROUND_1[1], status: 'active' }], 'r1-2', 'final')).toBeNull();
  });
});
