// Kari enters strokes on hole 1 in the app: with network the number is in the database at once,
// without it the phone keeps the number and sends it when the network is back. Then the same
// screen in the dark, with large text and on a small phone.
import { cast, check, end, finish, passordFor, runde, slag, telefon, til, wait } from './lib.mjs';
const who = await cast();
const game = await runde('App-slag', [who.kari, who.ola, who.per], who.kari);
const phone = telefon();
try {
  await phone.start();
  await phone.loggInn(who.kari.email, await passordFor(who.kari.id));
  await phone.tilHull();
  phone.bilde('1-hull-1');

  await phone.for(who.kari, 4);
  check('med nett: basen har slagene til Kari på hull 1', await til(() => slag(game, who.kari, 1), (n) => n === 4), 4);
  check('med nett: hullet viser tallet', (await phone.viser(who.kari, 4)).includes('4'), true);

  await phone.nett(false);
  await phone.for(who.ola, 5);
  check('uten nett: hullet viser tallet', (await phone.viser(who.ola, 5)).includes('5'), true);
  await wait(5000);
  phone.bilde('2-uten-nett');
  check('uten nett: basen har ikke slagene til Ola', await slag(game, who.ola, 1), undefined);
  await phone.nett(true);
  check('nettet er tilbake: basen har slagene til Ola', await til(() => slag(game, who.ola, 1), (n) => n === 5, 90), 5);

  for (const [name, how] of [['3-morkt', { mork: true }], ['4-stor-skrift', { skrift: 1.3 }], ['5-liten-skjerm', { liten: true }]]) {
    await phone.skjerm(how);
    await phone.apne();
    await phone.tilHjem();
    phone.bilde(`${name}-hjem`);
    await phone.tilHull();
    await wait(1500);
    phone.bilde(`${name}-hull`);
    check(`${name}: tallrekka står på skjermen`, phone.ser('rail-option-4'), true);
  }
  check('slagene til Kari er fortsatt i basen', await slag(game, who.kari, 1), 4);
} finally {
  phone.siste();
  await finish(game);
}
end();
