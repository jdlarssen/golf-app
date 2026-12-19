// #3101 PR 2: «Rett banen» fra Klubbhuset (Type C). Lesingen og ruta er testet i
// `data/courseChange.test.ts`, regelen for hvem som retter i `lib/courses`. Her er
// koblingen: skjemaet står med banen, ordene følger måten, svaret går tilbake til
// Klubbhuset med kvitteringen, og en feil blir stående med det du har tastet.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { fetchCourseForChange, saveCourseChange } from '../data/courseChange';
import { createCourse } from '../data/createCourse';
import { isDeviceOnline } from '../data/syncTriggers';
import type { ScreenProps } from '../navigation';
import { SessionProvider } from '../session';
import { stackNavigation } from '../test/stackNavigation';
import { CreateCourse } from './CreateCourse';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('@react-navigation/native', () => ({
  usePreventRemove: jest.fn(),
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../data/syncTriggers', () => ({ isDeviceOnline: jest.fn(() => true) }));
jest.mock('../data/createCourse', () => ({ createCourse: jest.fn() }));
jest.mock('../data/similarCourses', () => ({ fetchSimilarCourses: jest.fn(async () => []) }));
jest.mock('../data/courseChange', () => ({ fetchCourseForChange: jest.fn(), saveCourseChange: jest.fn() }));

const loadMock = fetchCourseForChange as jest.Mock;
const saveMock = saveCourseChange as jest.Mock;
const onlineMock = isDeviceOnline as jest.Mock;

const HOLES = Array.from({ length: 18 }, (_, i) => ({
  hole_number: i + 1,
  par_mens: 4,
  par_ladies: 4,
  par_juniors: 4,
  stroke_index: i + 1,
}));
const GUL = {
  id: 't-gul',
  name: 'Gul',
  color: 'yellow',
  length_meters: null,
  slope_mens: 125,
  course_rating_mens: 70.5,
  par_total_mens: 72,
  slope_ladies: null,
  course_rating_ladies: null,
  par_total_ladies: null,
  slope_juniors: null,
  course_rating_juniors: null,
  par_total_juniors: null,
};
const LAYOUT = { name: 'Losby GK', nineHoles: false, holes: HOLES, teeBoxes: [GUL] };

function renderChange() {
  const navigation = {
    ...stackNavigation([{ name: 'Home' }, { name: 'Klubbhus' }, { name: 'CreateCourse' }]),
    setOptions: jest.fn(),
  };
  const view = render(
    <SessionProvider value={{ userId: 'me', email: 'kari@example.test' }}>
      <CreateCourse
        navigation={navigation as unknown as ScreenProps<'CreateCourse'>['navigation']}
        route={{ key: 'CreateCourse-1', name: 'CreateCourse', params: { courseId: 'c-losby', returnTo: 'Klubbhus' } }}
      />
    </SessionProvider>,
  );
  return { navigation, view };
}

beforeEach(() => {
  loadMock.mockReset();
  saveMock.mockReset();
  onlineMock.mockReturnValue(true);
});

it('din egen bane: «Rett banen», skjemaet fylt ut, og «Lagre» lagrer og går tilbake med kvitteringen', async () => {
  loadMock.mockResolvedValueOnce({ layout: LAYOUT, mode: 'direct', reason: 'not_yours', loadedAt: '2026-12-18T20:40:00Z', pendingSince: null });
  saveMock.mockResolvedValueOnce({ ok: true, mode: 'saved' });
  const { navigation, view } = renderChange();
  await view;

  expect(loadMock).toHaveBeenCalledWith('c-losby', 'me');
  expect(await screen.findByTestId('course-change-subtitle-direct')).toHaveTextContent(
    'Du la inn Losby GK, så du kan rette den selv.',
  );
  expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'Rett banen' });
  expect(screen.getByTestId('course-name').props.value).toBe('Losby GK');
  expect(screen.getByTestId('course-save')).toHaveTextContent('Lagre');
  // «Finnes banen alt?» hører til en ny bane.
  expect(screen.queryByTestId('similar-courses')).toBeNull();

  // Kari legger til en rød tee med dameslope og lagrer.
  await fireEvent.press(screen.getByTestId('tee-chip-red'));
  await fireEvent.changeText(screen.getByTestId('tee-1-slope-ladies'), '126');
  await fireEvent.changeText(screen.getByTestId('tee-1-cr-ladies'), '71,4');
  await fireEvent.press(screen.getByTestId('course-save'));

  expect(saveMock).toHaveBeenCalledTimes(1);
  const [courseId, parsed, loadedAt] = saveMock.mock.calls[0]!;
  expect(courseId).toBe('c-losby');
  // #3104 tillegg 1: tiden banen ble lest, følger med.
  expect(loadedAt).toBe('2026-12-18T20:40:00Z');
  expect(parsed.teeBoxes.map((t: { id: string | null; name: string }) => [t.id, t.name])).toEqual([
    ['t-gul', 'Gul'],
    [null, 'Rød'],
  ]);
  expect(navigation.popTo).toHaveBeenCalledWith('Klubbhus', { notice: 'course_saved', courseName: 'Losby GK' });
  expect(createCourse).not.toHaveBeenCalled();
});

it('en fast bane: «Foreslå en endring», ditt ventende forslag, og «Send forslaget»', async () => {
  loadMock.mockResolvedValueOnce({ layout: LAYOUT, mode: 'propose', reason: 'fixed', loadedAt: '2026-12-18T20:40:00Z', pendingSince: '2026-12-01T10:00:00Z' });
  saveMock.mockResolvedValueOnce({ ok: true, mode: 'proposed' });
  const { navigation, view } = renderChange();
  await view;

  expect(await screen.findByTestId('course-change-subtitle-propose')).toHaveTextContent(
    'Banen er fast. Admin ser over endringen før den gjelder.',
  );
  expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'Foreslå en endring' });
  expect(screen.getByTestId('course-change-pending')).toHaveTextContent(
    'Du har alt sendt et forslag 1. desember. Admin har ikke sett på det ennå. Et nytt forslag erstatter det gamle.',
  );
  expect(screen.getByTestId('course-save')).toHaveTextContent('Send forslaget');

  await fireEvent.changeText(screen.getByTestId('course-name'), 'Losby Golfklubb');
  await fireEvent.press(screen.getByTestId('course-save'));
  expect(navigation.popTo).toHaveBeenCalledWith('Klubbhus', { notice: 'course_proposed', courseName: 'Losby Golfklubb' });
});

it.each([
  ['rate_limited', 'Du har sendt mange forslag den siste timen. Prøv igjen litt senere.'],
  ['hole_count_locked', 'Banen er brukt i en runde, så antall hull kan ikke endres.'],
  ['no_changes', 'Du har ikke endret noe på banen ennå.'],
  ['network', 'Fikk ikke kontakt. Sjekk nettet og prøv igjen.'],
  [
    'course_changed',
    'Banen er endret mens du skrev. Gå tilbake og åpne banen på nytt, så ser du den slik den er nå. Det du har skrevet, blir borte.',
  ],
] as const)('svaret %s står under knappen, og skjemaet blir stående', async (reason, line) => {
  loadMock.mockResolvedValueOnce({ layout: LAYOUT, mode: 'propose', reason: 'fixed', loadedAt: '2026-12-18T20:40:00Z', pendingSince: null });
  saveMock.mockResolvedValueOnce({ ok: false, reason });
  const { navigation, view } = renderChange();
  await view;
  await fireEvent.changeText(await screen.findByTestId('course-name'), 'Losby Golfklubb');
  await fireEvent.press(screen.getByTestId('course-save'));
  expect(screen.getByTestId('course-save-error')).toHaveTextContent(line);
  expect(screen.getByTestId('course-name').props.value).toBe('Losby Golfklubb');
  expect(navigation.popTo).not.toHaveBeenCalled();
});

it('uten nett står feilen på skjermen, og ingenting sendes', async () => {
  loadMock.mockResolvedValueOnce({ layout: LAYOUT, mode: 'direct', reason: 'not_yours', loadedAt: '2026-12-18T20:40:00Z', pendingSince: null });
  const { view } = renderChange();
  await view;
  await screen.findByTestId('course-change-subtitle-direct');
  onlineMock.mockReturnValue(false);
  await fireEvent.press(screen.getByTestId('course-save'));
  expect(screen.getByTestId('course-save-error')).toHaveTextContent('Fikk ikke kontakt. Sjekk nettet og prøv igjen.');
  expect(saveMock).not.toHaveBeenCalled();
});

it('feiler lesingen, står feilen med «Prøv igjen»; en slettet bane sier det', async () => {
  const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
  loadMock.mockRejectedValueOnce(new Error('nede')).mockResolvedValueOnce(null);
  const { view } = renderChange();
  await view;
  expect(await screen.findByTestId('course-change-load-failed')).toHaveTextContent(
    'Fikk ikke tak i banen. Sjekk nettet og prøv igjen.Prøv igjen',
  );
  await act(async () => {
    fireEvent.press(screen.getByTestId('course-change-retry'));
  });
  expect(await screen.findByTestId('course-change-load-failed')).toHaveTextContent('Fant ikke banen. Den kan være slettet.');
  expect(screen.queryByTestId('course-change-retry')).toBeNull();
  logged.mockRestore();
});

it('en lagret tee tatt av og på igjen kommer tilbake med id-en og tallene (som på nettet)', async () => {
  loadMock.mockResolvedValueOnce({ layout: LAYOUT, mode: 'direct', reason: 'not_yours', loadedAt: '2026-12-18T20:40:00Z', pendingSince: null });
  saveMock.mockResolvedValueOnce({ ok: true, mode: 'saved' });
  const { view } = renderChange();
  await view;
  await screen.findByTestId('course-change-subtitle-direct');

  await fireEvent.press(screen.getByTestId('tee-chip-yellow'));
  expect(screen.queryByTestId('tee-0-slope-mens')).toBeNull();
  await fireEvent.press(screen.getByTestId('tee-chip-yellow'));
  expect(screen.getByTestId('tee-0-slope-mens').props.value).toBe('125');

  await fireEvent.changeText(screen.getByTestId('course-name'), 'Losby Golfklubb');
  await fireEvent.press(screen.getByTestId('course-save'));
  const [, parsed] = saveMock.mock.calls[0]!;
  expect(parsed.teeBoxes).toEqual([expect.objectContaining({ id: 't-gul', slope_mens: 125, course_rating_mens: 70.5 })]);
});

it('en bane med juniortall åpner med juniorkolonnen, så tallene synes', async () => {
  const junior = { ...GUL, slope_juniors: 120, course_rating_juniors: 68.2, par_total_juniors: 72 };
  loadMock.mockResolvedValueOnce({ layout: { ...LAYOUT, teeBoxes: [junior] }, mode: 'direct', reason: 'not_yours', loadedAt: '2026-12-18T20:40:00Z', pendingSince: null });
  const { view } = renderChange();
  await view;
  await screen.findByTestId('course-change-subtitle-direct');
  expect(screen.getByTestId('tee-0-slope-juniors').props.value).toBe('120');
});

// #3097 G og J: et trykk på par, en tee-brikke eller «Lagre» virker med tastaturet
// oppe. Innstillingen kommer fra KEYBOARD_SCROLL_PROPS, som veiviseren.
it('«Rett banen»: rullefeltet slipper trykket fram med tastaturet oppe', async () => {
  loadMock.mockResolvedValueOnce({ layout: LAYOUT, mode: 'direct', reason: 'not_yours', loadedAt: '2026-12-18T20:40:00Z', pendingSince: null });
  const { view } = renderChange();
  await view;
  await screen.findByTestId('course-change-subtitle-direct');
  expect(screen.getByTestId('create-course-screen').props.keyboardShouldPersistTaps).toBe('handled');
});

it('toppen sier «Bane» mens banen lastes, ikke «Ny bane»', async () => {
  loadMock.mockReturnValueOnce(new Promise(() => undefined));
  const { navigation, view } = renderChange();
  await view;
  expect(screen.getByTestId('course-change-loading')).toBeTruthy();
  expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'Bane' });
});

it('lukkes juniorkolonnen, tømmes juniortallene også på en tee som er tatt av', async () => {
  const junior = { ...GUL, slope_juniors: 120, course_rating_juniors: 68.2, par_total_juniors: 72 };
  const red = { ...GUL, id: 't-rod', name: 'Rød', color: 'red', slope_juniors: 118, course_rating_juniors: 67.1 };
  loadMock.mockResolvedValueOnce({ layout: { ...LAYOUT, teeBoxes: [junior, red] }, mode: 'direct', reason: 'not_yours', loadedAt: '2026-12-18T20:40:00Z', pendingSince: null });
  saveMock.mockResolvedValueOnce({ ok: true, mode: 'saved' });
  const { view } = renderChange();
  await view;
  await screen.findByTestId('course-change-subtitle-direct');

  await fireEvent.press(screen.getByTestId('tee-chip-yellow'));
  await fireEvent.press(screen.getByTestId('tee-juniors-toggle'));
  await fireEvent.press(screen.getByTestId('tee-chip-yellow'));
  expect(screen.queryByTestId('tee-1-slope-juniors')).toBeNull();

  await fireEvent.changeText(screen.getByTestId('course-name'), 'Losby Golfklubb');
  await fireEvent.press(screen.getByTestId('course-save'));
  const [, parsed] = saveMock.mock.calls[0]!;
  expect(parsed.teeBoxes).toEqual([
    expect.objectContaining({ id: 't-rod', slope_juniors: null, course_rating_juniors: null }),
    expect.objectContaining({ id: 't-gul', slope_mens: 125, slope_juniors: null, course_rating_juniors: null }),
  ]);
});

it('admin på en annens bane: «Rett banen» med admin-linja, ikke «Du la inn …»', async () => {
  loadMock.mockResolvedValueOnce({ layout: LAYOUT, mode: 'direct', asAdmin: true, reason: 'fixed', loadedAt: '2026-12-18T20:40:00Z', pendingSince: null });
  const { navigation, view } = renderChange();
  await view;
  expect(await screen.findByTestId('course-change-subtitle-direct')).toHaveTextContent(
    'Du er admin, så endringen gjelder med en gang.',
  );
  expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'Rett banen' });
  expect(screen.getByTestId('course-save')).toHaveTextContent('Lagre');
});

it('en annens bane som ikke er fast: «Foreslå en endring» uten «Banen er fast» (#3104 tillegg 1)', async () => {
  loadMock.mockResolvedValueOnce({ layout: LAYOUT, mode: 'propose', reason: 'not_yours', loadedAt: '2026-12-18T20:40:00Z', pendingSince: null });
  const { view } = renderChange();
  await view;
  const line = await screen.findByTestId('course-change-subtitle-propose');
  expect(line).toHaveTextContent('Noen andre la inn banen, så admin ser over endringen før den gjelder.');
  expect(line).not.toHaveTextContent('Banen er fast');
});
