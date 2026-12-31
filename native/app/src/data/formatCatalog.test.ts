// native/app/src/data/formatCatalog.test.ts
// Format-gaten: nøyaktig modiene appen lager når DB-lesingen lykkes, og en ÆRLIG
// feil når den ikke gjør det.
//
// Den siste raden er den viktige. En tom formatliste og en feilet henting ser
// like ut på skjermen hvis koden ikke skiller dem — og arrangøren ville trodd
// appen ikke kan opprette spill i det hele tatt (#1832-guardrailen).
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { APP_SUPPORTED_MODES } from '../lib/appFormats';
import { useFreshModules } from '../test/harness';

jest.mock('../supabase', () => require('../test/supabaseMock'));

type Mocks = typeof import('../test/supabaseMock');
type Catalog = typeof import('./formatCatalog');

function mocks(): Mocks {
  return require('../test/supabaseMock') as Mocks;
}

function catalog(): Catalog {
  return require('./formatCatalog') as Catalog;
}

/** Alle støttede som aktive `formats`-rader, i vilkårlig DB-rekkefølge. */
const FORMAT_ROWS = APP_SUPPORTED_MODES.map((slug, i) => ({
  slug,
  icon_key: `icon-${i}`,
}));

/** Alle støttede som synlige mappinger, med sort_order = omvendt av lista. */
const MAPPING_ROWS = APP_SUPPORTED_MODES.map((slug, i) => ({
  format_slug: slug,
  is_primary: i < 2,
  sort_order: APP_SUPPORTED_MODES.length - i,
}));

describe('fetchFormatCatalog', () => {
  useFreshModules();

  it('gir nøyaktig de støttede modiene når lesingen lykkes', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      formats: [queryStub({ data: FORMAT_ROWS, error: null })],
      format_intent_mapping: [queryStub({ data: MAPPING_ROWS, error: null })],
    });

    const entries = await catalog().fetchFormatCatalog('kompis');
    expect(entries.map((e) => e.slug).sort()).toEqual([...APP_SUPPORTED_MODES].sort());
  });

  // #3209: formatet er av i katalogen (0284), mens raden for typen er synlig.
  it('et format som er av, vises ikke, selv om appen har det og raden for typen er synlig', async () => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const formats = queryStub({ data: FORMAT_ROWS.filter((row) => row.slug !== 'mixed_round'), error: null });
    routeFrom({
      formats: [formats],
      format_intent_mapping: [queryStub({ data: MAPPING_ROWS, error: null })],
    });

    const entries = await catalog().fetchFormatCatalog('kompis');
    expect(stepArgs(formats, 'eq')).toEqual([['is_active', true]]);
    expect(MAPPING_ROWS.map((row) => row.format_slug)).toContain('mixed_round');
    expect(entries.map((e) => e.slug)).not.toContain('mixed_round');
  });

  it('sorterer på sort_order og bærer etikett + ikon', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      formats: [
        queryStub({
          data: [
            { slug: 'wolf', icon_key: 'wolf-icon' },
            { slug: 'stableford', icon_key: 'stableford-icon' },
          ],
          error: null,
        }),
      ],
      format_intent_mapping: [
        queryStub({
          data: [
            { format_slug: 'wolf', is_primary: false, sort_order: 9 },
            { format_slug: 'stableford', is_primary: true, sort_order: 1 },
          ],
          error: null,
        }),
      ],
    });

    expect(await catalog().fetchFormatCatalog('kompis')).toEqual([
      {
        slug: 'stableford',
        label: 'Stableford',
        iconKey: 'stableford-icon',
        isPrimary: true,
        sortOrder: 1,
      },
      {
        slug: 'wolf',
        label: 'Wolf',
        iconKey: 'wolf-icon',
        isPrimary: false,
        sortOrder: 9,
      },
    ]);
  });

  // #2753: typen styrer lista. Filteret ligger i spørringen, så testen ser at
  // det faktisk sendes, og at rekkefølgen er nettets: primærformatene først,
  // så typens egen sort_order (#3097).
  it.each(['kompis', 'klubb'] as const)('spør bare etter mappingene for %s', async (intent) => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const mapping = queryStub({ data: MAPPING_ROWS, error: null });
    routeFrom({
      formats: [queryStub({ data: FORMAT_ROWS, error: null })],
      format_intent_mapping: [mapping],
    });

    const entries = await catalog().fetchFormatCatalog(intent);
    expect(stepArgs(mapping, 'eq')).toEqual([
      ['intent', intent],
      ['is_visible', true],
    ]);
    expect(entries.map((e) => [e.isPrimary, e.sortOrder])).toEqual(
      [...entries]
        .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder)
        .map((e) => [e.isPrimary, e.sortOrder]),
    );
    // Primærformatene har den høyeste sort_order i riggen, og står likevel først.
    expect(entries.slice(0, 2).every((e) => e.isPrimary)).toBe(true);
  });

  it('bryter likt sort_order på slug', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      formats: [
        queryStub({
          data: [
            { slug: 'wolf', icon_key: 'w' },
            { slug: 'skins', icon_key: 's' },
          ],
          error: null,
        }),
      ],
      format_intent_mapping: [
        queryStub({
          data: [
            { format_slug: 'wolf', is_primary: false, sort_order: 5 },
            { format_slug: 'skins', is_primary: false, sort_order: 5 },
          ],
          error: null,
        }),
      ],
    });

    expect((await catalog().fetchFormatCatalog('kompis')).map((e) => e.slug)).toEqual([
      'skins',
      'wolf',
    ]);
  });

  it('dropper et aktivt format uten synlig mapping', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      formats: [queryStub({ data: FORMAT_ROWS, error: null })],
      format_intent_mapping: [
        queryStub({
          data: MAPPING_ROWS.filter((m) => m.format_slug !== 'wolf'),
          error: null,
        }),
      ],
    });

    const slugs = (await catalog().fetchFormatCatalog('kompis')).map((e) => e.slug);
    expect(slugs).not.toContain('wolf');
    expect(slugs).toHaveLength(APP_SUPPORTED_MODES.length - 1);
  });

  it('dropper et synlig format som ikke er aktivt', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      // `is_active`-filteret ligger i spørringen, så et deaktivert format
      // kommer rett og slett ikke tilbake.
      formats: [
        queryStub({ data: FORMAT_ROWS.filter((f) => f.slug !== 'skins'), error: null }),
      ],
      format_intent_mapping: [queryStub({ data: MAPPING_ROWS, error: null })],
    });

    const slugs = (await catalog().fetchFormatCatalog('kompis')).map((e) => e.slug);
    expect(slugs).not.toContain('skins');
  });

  it('gir tom liste når DB-en svarer at ingenting er synlig', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      formats: [queryStub({ data: [], error: null })],
      format_intent_mapping: [queryStub({ data: [], error: null })],
    });

    // Tom liste ER et svar: admin har slått av alt. Det skal IKKE kaste.
    await expect(catalog().fetchFormatCatalog('kompis')).resolves.toEqual([]);
  });

  // #1832-guardrailen: en feilet henting må kunne skilles fra en tom liste,
  // ellers ser «vi vet ikke» ut som «det finnes ingenting».
  it.each([
    ['formats', { formats: true }],
    ['format_intent_mapping', { formats: false }],
  ])('kaster når spørringen mot %s feiler', async (_name, { formats }) => {
    const { queryStub, routeFrom } = mocks();
    const boom = { data: null, error: { message: 'nettverket falt' } };
    const fine = { data: [], error: null };
    routeFrom({
      formats: [queryStub(formats ? boom : fine)],
      format_intent_mapping: [queryStub(formats ? fine : boom)],
    });

    await expect(catalog().fetchFormatCatalog('kompis')).rejects.toThrow('nettverket falt');
  });

  it('har en egen note for den feilede hentingen', () => {
    expect(catalog().FORMAT_CATALOG_FETCH_NOTE).toBe(
      'Fikk ikke hentet formatene. Sjekk nettet og prøv igjen.',
    );
  });
});
