import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';

/** The first element in the tree that `match` accepts, children and all. For async server components, which a test calls as functions. */
export function findElement(
  node: ReactNode,
  match: (element: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) return Children.toArray(node).reduce<ReturnType<typeof findElement>>((hit, child) => hit ?? findElement(child, match), null);
  if (!isValidElement<Record<string, unknown>>(node)) return null;
  return match(node) ? node : findElement(node.props.children as ReactNode, match);
}
