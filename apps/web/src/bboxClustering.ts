import type { LayoutBox } from "./api.ts";

export interface PositionedBox {
  readonly id: string;
  readonly type: string;
  readonly bbox: LayoutBox;
}

export interface BboxRenderInfo {
  readonly id: string;
  readonly zIndex: number;
  readonly holes: ReadonlyArray<LayoutBox>;
}

const EPSILON = 1e-6;

const boxesOverlap = (a: LayoutBox, b: LayoutBox): boolean => {
  const aRight = a.left + a.width;
  const aBottom = a.top + a.height;
  const bRight = b.left + b.width;
  const bBottom = b.top + b.height;
  return !(aRight <= b.left + EPSILON || bRight <= a.left + EPSILON || aBottom <= b.top + EPSILON || bBottom <= a.top + EPSILON);
};

/**
 * Mirrors Studio's transitive overlap clustering:
 * - Groups overlapping boxes into clusters.
 * - Sorts largest area first so smaller boxes sit on top and remain clickable.
 * - Computes overlap holes so translucent SVG fills do not compound.
 */
export const getBboxRenderInfo = (items: ReadonlyArray<PositionedBox>): Map<string, BboxRenderInfo> => {
  const result = new Map<string, BboxRenderInfo>();
  if (items.length === 0) return result;

  const n = items.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let cur = x;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur] ?? cur] ?? cur;
      cur = parent[cur] ?? cur;
    }
    return cur;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = items[i];
      const b = items[j];
      if (a !== undefined && b !== undefined && boxesOverlap(a.bbox, b.bbox)) union(i, j);
    }
  }

  const clusters = new Map<number, Array<PositionedBox>>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const item = items[i];
    if (item === undefined) continue;
    const list = clusters.get(root);
    if (list === undefined) clusters.set(root, [item]);
    else list.push(item);
  }

  for (const cluster of clusters.values()) {
    const sorted = [...cluster].sort(
      (a, b) => b.bbox.width * b.bbox.height - a.bbox.width * a.bbox.height || a.id.localeCompare(b.id),
    );
    for (let i = 0; i < sorted.length; i++) {
      const current = sorted[i];
      if (current === undefined) continue;
      const holes: Array<LayoutBox> = [];
      for (let j = i + 1; j < sorted.length; j++) {
        const above = sorted[j];
        if (above !== undefined && boxesOverlap(current.bbox, above.bbox)) holes.push(above.bbox);
      }
      result.set(current.id, { id: current.id, zIndex: i + 1, holes });
    }
  }

  return result;
};
