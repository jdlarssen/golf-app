// native/app/src/components/leaderboard/Medal.test.tsx
// Medaljen på delebildet: hele sirkelen får plass på tegneflaten. Type B.
import { render, screen } from '@testing-library/react-native';
import { Medal } from './Medal';

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };

function find(node: Node | string | null, type: string): Node | null {
  if (node === null || typeof node === 'string') return null;
  if (node.type === type) return node;
  for (const child of node.children ?? []) {
    const hit = find(child, type);
    if (hit) return hit;
  }
  return null;
}

// 76 piksler på delebildet er 25,33 punkter. iOS runder flaten ned til hele piksler.
it.each([
  [76 / 3, 26],
  [30, 30],
])('en medalje på %d punkter tegnes på en flate på %d', async (size, surface) => {
  await render(<Medal rank={2} size={size} label="2" labelStyle={null} />);
  const tree = screen.toJSON() as unknown as Node;
  const svg = find(tree, 'RNSVGSvgView');
  expect(svg?.props.bbWidth).toBe(surface);
  expect(svg?.props.bbHeight).toBe(surface);
  expect(find(tree, 'RNSVGCircle')?.props.r).toBe(size / 2);
});
