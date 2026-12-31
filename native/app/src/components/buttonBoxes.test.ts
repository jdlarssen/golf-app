// #3044: with large text a label breaks over two lines. A button with a fixed
// height cuts it, and a label without `textAlign` stands to the left in the pill.
// So a button that holds text grows (`minHeight`), and its label is centred, like
// `ui.button` and `ui.buttonText` in `theme.ts`. Reads the source, because the
// test renderer has no text layout.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..');

/** A width in points or a named size: a round button with a sign or a few characters. It keeps its shape. */
const FIXED_WIDTH = /(?<![a-zA-Z])width: (?:\d|[A-Z])/;
const FIXED_HEIGHT = /(?<![a-zA-Z])height: /;

/** Text that belongs to the left, or one of several texts on a card. */
const LEFT = new Set([
  'components/create/CourseStep.tsx card',
  'components/create/CourseStep.tsx tee',
  'components/create/PlayersStep.tsx card',
  'components/create/ReadyParts.tsx fieldButton',
  'components/hole/ScoreRail.tsx option',
  'components/hole/TeeShotPicker.tsx button',
]);

/** The owner merges changes in these files, so they come on their own. */
const OWN_PULL_REQUEST = new Set(['screens/Login.tsx', 'screens/AiConsentQuestion.tsx']);

type Button = { where: string; names: string[]; box: string; labels: { names: string[]; oneLine: boolean; style: string }[] };

/** The end of the bracket that opens at `from`. */
function closing(text: string, from: number, open: string, close: string): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth === 0) return i;
  }
  return text.length;
}

function sheet(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of text.matchAll(/^ {2,4}(\w+): \{/gm)) {
    const from = m.index + m[0].length - 1;
    out.set(m[1]!, text.slice(from, closing(text, from, '{', '}') + 1));
  }
  return out;
}

/** The end of an opening tag: the first `>` outside braces. */
function tagEnd(text: string, from: number): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') depth--;
    else if (text[i] === '>' && depth === 0) return i;
  }
  return text.length;
}

function buttons(file: string): Button[] {
  const text = readFileSync(file, 'utf8');
  const styles = sheet(text);
  const used = (tag: string) => [...tag.matchAll(/styles\.(\w+)/g)].map((m) => m[1]!).filter((n) => styles.has(n));
  const css = (names: string[]) => names.map((n) => styles.get(n)).join(' ');
  return [...text.matchAll(/<Tap\b/g)].flatMap((m) => {
    const end = tagEnd(text, m.index);
    if (text[end - 1] === '/') return [];
    const names = used(text.slice(m.index, end));
    const body = text.slice(end, text.indexOf('</Tap>', end));
    const labels = [...body.matchAll(/<Text\b/g)].map((t) => {
      const tag = body.slice(t.index, tagEnd(body, t.index));
      return { names: used(tag), oneLine: tag.includes('numberOfLines'), style: css(used(tag)) };
    });
    const line = text.slice(0, m.index).split('\n').length;
    return labels.length > 0 ? [{ where: `${relative(SRC, file)}:${line}`, names, box: css(names), labels }] : [];
  });
}

const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'));
const all = files.filter((f) => !OWN_PULL_REQUEST.has(f)).flatMap((f) => buttons(join(SRC, f)));

it('finds the buttons', () => {
  expect(all.length).toBeGreaterThan(200);
});

it('a button that holds text can grow', () => {
  const cut = all.filter((b) => FIXED_HEIGHT.test(b.box) && !FIXED_WIDTH.test(b.box));
  expect(cut.map((b) => `${b.where} ${b.names.join('+')}`)).toEqual([]);
});

it('the label of a pill is centred', () => {
  const isLeft = (b: Button) => LEFT.has(`${b.where.split(':')[0]} ${b.names[0]}`);
  const pills = all.filter(
    (b) => /justifyContent: 'center'/.test(b.box) && /borderRadius/.test(b.box) && !/flexDirection: 'row'/.test(b.box) && !FIXED_WIDTH.test(b.box) && !isLeft(b),
  );
  const off = pills.flatMap((b) =>
    b.labels.filter((l) => l.names.length > 0 && !l.oneLine && !l.style.includes('textAlign')).map((l) => `${b.where} ${l.names.join('+')}`),
  );
  expect(off).toEqual([]);
});

// The ends of a pill follow its height. With 999 the ends of three lines are so round that the letters fall outside.
it('a button that grows keeps the corners of its normal height', () => {
  const round = all.filter((b) => /borderRadius: 999/.test(b.box) && /minHeight/.test(b.box) && !FIXED_WIDTH.test(b.box));
  const theme = readFileSync(join(SRC, 'theme.ts'), 'utf8').match(/borderRadius: 999,\n(?: +border.*\n)* +minHeight/g) ?? [];
  expect([...round.map((b) => `${b.where} ${b.names.join('+')}`), ...theme]).toEqual([]);
});
