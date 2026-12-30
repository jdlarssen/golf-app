import type { KnockoutSize } from '@/lib/knockout/setup';

// From how wide a screen the whole tree has room (#3199), and what the page looks like
// there: everything has the left edge of the tree, and the balls stand two by two. The
// numbers are the width of the tree in `treeLayout`. Whole class names, so Tailwind finds them.

export type Wide = Record<'from', number> & Record<'hidden' | 'shown' | 'page' | 'tree' | 'heads' | 'top' | 'balls' | 'fold', string>;

export const WIDE: Record<KnockoutSize, Wide> = {
  8: {
    from: 758,
    hidden: 'min-[758px]:hidden',
    shown: 'min-[758px]:block',
    page: 'min-[758px]:max-w-[758px]',
    tree: 'min-[758px]:mt-6',
    heads: 'min-[758px]:h-7',
    top: 'min-[758px]:max-w-[408px]',
    balls: 'min-[758px]:grid-cols-2',
    fold: 'min-[758px]:w-[calc(50%-12px)]',
  },
  16: {
    from: 1012,
    hidden: 'min-[1012px]:hidden',
    shown: 'min-[1012px]:block',
    page: 'min-[1012px]:max-w-[1012px]',
    tree: 'min-[1012px]:mt-6',
    heads: 'min-[1012px]:h-7',
    top: 'min-[1012px]:max-w-[408px]',
    balls: 'min-[1012px]:grid-cols-2',
    fold: 'min-[1012px]:w-[calc(50%-12px)]',
  },
};
