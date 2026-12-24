import React from "react";

type Props = { deps: readonly unknown[]; render: () => React.ReactNode };

/**
 * Draws `render()` again only when something in `deps` changed. For long lists written inside one big
 * screen: opening or dragging one stop then redraws that stop, not all twenty.
 * Everything `render` reads that can change must be in `deps`, or the row would show old values.
 */
export const Keep = React.memo(
  ({ render }: Props) => <>{render()}</>,
  (a, b) => a.deps.length === b.deps.length && a.deps.every((v, i) => Object.is(v, b.deps[i])),
);
