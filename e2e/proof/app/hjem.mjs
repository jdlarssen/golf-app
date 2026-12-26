// The app opens, Kari signs in with e-mail and password, and Home shows what the database holds:
// «Onsdagsrunden», the finished round from ../seed.mjs.
import { cast, check, end, passordFor, telefon, wait } from './lib.mjs';
const who = await cast();
const phone = telefon();
try {
  const password = await passordFor(who.kari.id);
  await phone.start();
  await phone.loggInn(who.kari.email, password);
  await wait(3000);
  phone.bilde('hjem');
  check('Hjem er oppe', phone.ser('home-screen'), true);
  check('Hjem melder ingen feil', phone.ser('home-error'), false);
  check('Hjem viser runden fra basen', await phone.rull({ text: 'Onsdagsrunden' }), true);
  phone.bilde('hjem-siste-runde');
} finally {
  phone.siste();
}
end();
