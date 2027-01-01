import { isValidElement, type ComponentType, type ReactElement, type ReactNode } from 'react';

/**
 * What a server page mounts, with its key: the element for `target` in the tree the
 * page returned. A page that streams its form keeps it in an async component of its
 * own; `body` is that component's name.
 */
export async function findMount<P>(
  node: ReactNode,
  target: ComponentType<P> | string,
  body?: string,
): Promise<ReactElement<P> | null> {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = await findMount(child, target, body);
      if (hit) return hit;
    }
    return null;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) return null;
  // The comparison is the proof that the props are P; TypeScript cannot follow it.
  if (node.type === target) return node as unknown as ReactElement<P>;
  if (typeof node.type === 'function' && node.type.name === body) {
    const draw = node.type as (props: unknown) => Promise<ReactNode>;
    return findMount(await draw(node.props), target, body);
  }
  return findMount(node.props.children, target, body);
}

/**
 * A client whose reads answer by table, whatever filters are chained on. A read that
 * `fails` picks out answers with an error and no rows. `ids` is the list of an `.in()`.
 */
export function readsByTable(
  rows: (table: string, columns: string, ids: readonly unknown[] | null) => unknown,
  fails: (table: string, columns: string) => boolean = () => false,
) {
  return {
    from(table: string) {
      let columns = '';
      let ids: readonly unknown[] | null = null;
      const query: object = new Proxy(
        {},
        {
          get(_target, method) {
            if (method === 'then') {
              return (resolve: (result: unknown) => void) =>
                resolve(
                  fails(table, columns)
                    ? { data: null, error: new Error(`read failed: ${table}`), count: null }
                    : { data: rows(table, columns, ids), error: null, count: 0 },
                );
            }
            return (...args: unknown[]) => {
              if (method === 'select') columns = String(args[0]);
              if (method === 'in') ids = args[1] as readonly unknown[];
              return query;
            };
          },
        },
      );
      return query;
    },
  };
}
