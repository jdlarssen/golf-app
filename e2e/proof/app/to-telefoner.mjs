// Kari and Ola in the same round, each with a phone. A stroke on one shows on the other. Then Ola
// loses the network: both go on, and both are right when Ola is back.
import { cast, check, end, finish, passordFor, runde, slag, telefon, til, wait } from './lib.mjs';
const who = await cast();
// Per and Selma keep the hole open: nobody is led on to hole 2.
const game = await runde('App-to', [who.kari, who.ola, who.per, who.selma], who.kari);
const kari = telefon('emulator-5554', 'kari-');
const ola = telefon('emulator-5556', 'ola-');
const shows = async (what, phone, user, strokes, seconds) => check(what, (await phone.viser(user, strokes, seconds)).split(' ').includes(String(strokes)), true);
try {
  for (const [phone, user] of [[kari, who.kari], [ola, who.ola]]) {
    await phone.start();
    await phone.loggInn(user.email, await passordFor(user.id));
    await phone.tilHull();
  }

  await kari.for(who.kari, 4);
  check('basen har slagene Kari førte', await til(() => slag(game, who.kari, 1), (n) => n === 4), 4);
  await shows('telefonen til Ola viser slagene Kari førte', ola, who.kari, 4);
  await ola.for(who.ola, 5);
  await shows('telefonen til Kari viser slagene Ola førte', kari, who.ola, 5);
  kari.bilde('1-begge-fort'); ola.bilde('1-begge-fort');

  await ola.nett(false);
  await ola.for(who.per, 6);
  await kari.for(who.kari, 3);
  check('basen har rettingen til Kari', await til(() => slag(game, who.kari, 1), (n) => n === 3), 3);
  await wait(5000);
  check('Ola uten nett: slagene til Per er ikke i basen', await slag(game, who.per, 1), undefined);
  await shows('Ola uten nett: telefonen har slagene til Per', ola, who.per, 6);
  await shows('Ola uten nett: telefonen har det gamle tallet til Kari', ola, who.kari, 4);
  ola.bilde('2-uten-nett');

  await ola.nett(true);
  check('Ola er tilbake: basen har slagene til Per', await til(() => slag(game, who.per, 1), (n) => n === 6, 90), 6);
  await shows('Ola er tilbake: telefonen har rettingen til Kari', ola, who.kari, 3, 90);
  await shows('telefonen til Kari viser slagene til Per', kari, who.per, 6, 90);
  check('rettingen til Kari står fortsatt i basen', await slag(game, who.kari, 1), 3);
  kari.bilde('3-til-slutt'); ola.bilde('3-til-slutt');
} finally {
  kari.siste();
  ola.siste();
  await finish(game);
}
end();
