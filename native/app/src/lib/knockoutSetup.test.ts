// Type A (#3199): trekningen arrangøren ser før sluttspillet er publisert.
import { drawKnockout, kindOfDraw, swapInDraw, type DrawPlayer } from './knockoutSetup';

const players: DrawPlayer[] = [12, 3, 20, 8, 30, 15, 5, 25].map((hcpIndex, i) => ({ userId: `p${i + 1}`, hcpIndex }));
const everyone = players.map((p) => p.userId).sort();

describe('trekningen', () => {
  it('tilfeldig: alle er med én gang, og en ny trekning gir andre baller', () => {
    const inOrder = drawKnockout('random', players, () => 0.999);
    const another = drawKnockout('random', players, () => 0);
    expect(inOrder.balls.flat().sort()).toEqual(everyone);
    expect(another.balls.flat().sort()).toEqual(everyone);
    expect(another.balls).not.toEqual(inOrder.balls);
    expect(kindOfDraw(inOrder)).toBe('random');
  });

  it('etter handicap: den laveste møter den høyeste', () => {
    const draw = drawKnockout('handicap', players);
    expect(draw.balls[0].slice(0, 2)).toEqual(['p2', 'p5']);
    expect(kindOfDraw(draw)).toBe('handicap');
  });

  it('etter handicap med en som mangler det: trekningen er tilfeldig, og sier det', () => {
    const draw = drawKnockout('handicap', [...players.slice(1), { userId: 'p1', hcpIndex: null }]);
    expect(kindOfDraw(draw)).toBe('random');
    expect(draw.balls.flat().sort()).toEqual(everyone);
  });

  it('et bytte gjør trekningen til arrangørens egen, og en ny trekning tar det bort', () => {
    const drawn = drawKnockout('handicap', players);
    const swapped = swapInDraw(drawn, 'p2', 'p1');
    expect(swapped.balls.flat().indexOf('p1')).toBe(drawn.balls.flat().indexOf('p2'));
    expect(kindOfDraw(swapped)).toBe('manual');
    expect(kindOfDraw(drawKnockout('random', players))).toBe('random');
  });

  it('samme spiller to ganger er ikke et bytte', () => {
    const drawn = drawKnockout('random', players);
    expect(swapInDraw(drawn, 'p1', 'p1')).toBe(drawn);
  });
});
