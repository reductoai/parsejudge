import { number, record } from "./json.ts";

type Block = Record<string, unknown>;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const boxOf = (block: Block): Box | undefined => {
  const box = record(record(block.Geometry).BoundingBox);
  const left = number(box.Left);
  const top = number(box.Top);
  const width = number(box.Width);
  const height = number(box.Height);
  if (left === undefined || top === undefined || width === undefined || height === undefined) return undefined;
  return width > 0 && height > 0 ? { left, top, right: left + width, bottom: top + height } : undefined;
};

/** Share of `inner` that lies inside `outer`. */
const coverage = (inner: Box, outer: Box): number => {
  const width = Math.min(inner.right, outer.right) - Math.max(inner.left, outer.left);
  const height = Math.min(inner.bottom, outer.bottom) - Math.max(inner.top, outer.top);
  if (width <= 0 || height <= 0) return 0;
  return (width * height) / ((inner.right - inner.left) * (inner.bottom - inner.top));
};

/**
 * Finds the TABLE blocks that belong to each LAYOUT_TABLE block. Textract does not link the two, and it can detect
 * a table without a LAYOUT_TABLE or the reverse, so a table goes to the LAYOUT_TABLE that holds most of its area.
 * Blocks are paired in order only when a bounding box is missing.
 */
export const matchTextractTables = (
  layouts: ReadonlyArray<Block>,
  tables: ReadonlyArray<Block>,
): ReadonlyMap<Block, ReadonlyArray<Block>> => {
  const layoutBoxes = layouts.flatMap((layout) => {
    const box = boxOf(layout);
    return box === undefined ? [] : [{ layout, box }];
  });
  const tableBoxes = tables.flatMap((table) => {
    const box = boxOf(table);
    return box === undefined ? [] : [{ table, box }];
  });
  if (layoutBoxes.length < layouts.length || tableBoxes.length < tables.length) {
    return new Map(
      layouts.flatMap((layout, index) => {
        const table = tables[index];
        return table === undefined ? [] : [[layout, [table]] as const];
      }),
    );
  }
  const matched = new Map<Block, Array<Block>>();
  for (const { table, box } of [...tableBoxes].sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left)) {
    const owner = layoutBoxes.find((candidate) => coverage(box, candidate.box) > 0.5)?.layout;
    if (owner !== undefined) matched.set(owner, [...(matched.get(owner) ?? []), table]);
  }
  return matched;
};
