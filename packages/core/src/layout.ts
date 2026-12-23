import { Schema } from "effect";
import { array, number, record, string } from "./json.ts";
import { matchTextractTables } from "./textract-tables.ts";

/** Normalized bounding box in [0, 1] relative to page width and height. */
export const LayoutBox = Schema.Struct({
  left: Schema.Number,
  top: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
});
export type LayoutBox = typeof LayoutBox.Type;

/** One layout block extracted from a provider's raw parse output. */
export const LayoutBlock = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  content: Schema.String,
  bbox: Schema.NullOr(LayoutBox),
});
export type LayoutBlock = typeof LayoutBlock.Type;

type Json = Record<string, unknown>;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

const makeBox = (left: number, top: number, width: number, height: number): LayoutBox | null => {
  if (!Number.isFinite(left) || !Number.isFinite(top) || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (width <= 0 || height <= 0) return null;
  const x0 = clamp01(left);
  const y0 = clamp01(top);
  const x1 = clamp01(left + width);
  const y1 = clamp01(top + height);
  const w = round6(x1 - x0);
  const h = round6(y1 - y0);
  if (w <= 0 || h <= 0) return null;
  return { left: round6(x0), top: round6(y0), width: w, height: h };
};

const scaleCoords = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  pageW?: number,
  pageH?: number,
  alwaysNormalize = false,
): LayoutBox | null => {
  if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return null;
  const hasDims = pageW !== undefined && pageH !== undefined && pageW > 0 && pageH > 0;
  const needsScale = hasDims && (alwaysNormalize || Math.max(Math.abs(x0), Math.abs(y0), Math.abs(x1), Math.abs(y1)) > 1.001);
  const sx = needsScale ? pageW : 1;
  const sy = needsScale ? pageH : 1;
  const left = Math.min(x0, x1) / sx;
  const top = Math.min(y0, y1) / sy;
  const right = Math.max(x0, x1) / sx;
  const bottom = Math.max(y0, y1) / sy;
  return makeBox(left, top, right - left, bottom - top);
};

const boxFromPolygon = (polygon: unknown, pageW?: number, pageH?: number, alwaysNormalize = false): LayoutBox | null => {
  if (!Array.isArray(polygon) || polygon.length === 0) return null;
  const xs: Array<number> = [];
  const ys: Array<number> = [];
  if (typeof polygon[0] === "number") {
    for (let i = 0; i + 1 < polygon.length; i += 2) {
      const x = number(polygon[i]);
      const y = number(polygon[i + 1]);
      if (x !== undefined && y !== undefined) {
        xs.push(x);
        ys.push(y);
      }
    }
  } else if (Array.isArray(polygon[0])) {
    for (const pt of polygon) {
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const x = number(pt[0]);
      const y = number(pt[1]);
      if (x !== undefined && y !== undefined) {
        xs.push(x);
        ys.push(y);
      }
    }
  } else {
    for (const pt of polygon) {
      const p = record(pt);
      const x = number(p.x) ?? number(p.X);
      const y = number(p.y) ?? number(p.Y);
      if (x !== undefined && y !== undefined) {
        xs.push(x);
        ys.push(y);
      }
    }
  }
  if (xs.length === 0 || ys.length === 0) return null;
  return scaleCoords(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), pageW, pageH, alwaysNormalize);
};

const boxFromRect = (value: unknown, pageW?: number, pageH?: number, alwaysNormalize = false): LayoutBox | null => {
  if (Array.isArray(value)) {
    if (value.length === 4 && value.every((v) => typeof v === "number")) {
      const [x0, y0, x1, y1] = value as [number, number, number, number];
      return scaleCoords(x0, y0, x1, y1, pageW, pageH, alwaysNormalize);
    }
    return boxFromPolygon(value, pageW, pageH, alwaysNormalize);
  }
  const obj = record(value);
  if (Object.keys(obj).length === 0) return null;

  const left = number(obj.left) ?? number(obj.Left);
  const top = number(obj.top) ?? number(obj.Top);
  const width = number(obj.width) ?? number(obj.Width);
  const height = number(obj.height) ?? number(obj.Height);
  if (left !== undefined && top !== undefined && width !== undefined && height !== undefined) {
    return scaleCoords(left, top, left + width, top + height, pageW, pageH, alwaysNormalize);
  }

  const right = number(obj.right) ?? number(obj.Right);
  const bottom = number(obj.bottom) ?? number(obj.Bottom);
  if (left !== undefined && top !== undefined && right !== undefined && bottom !== undefined) {
    return scaleCoords(left, top, right, bottom, pageW, pageH, alwaysNormalize);
  }

  const x = number(obj.x);
  const y = number(obj.y);
  const w = number(obj.w) ?? width;
  const h = number(obj.h) ?? height;
  if (x !== undefined && y !== undefined && w !== undefined && h !== undefined) {
    return scaleCoords(x, y, x + w, y + h, pageW, pageH, alwaysNormalize);
  }

  const x0 = number(obj.x0) ?? number(obj.x_min) ?? number(obj.top_left_x);
  const y0 = number(obj.y0) ?? number(obj.y_min) ?? number(obj.top_left_y);
  const x1 = number(obj.x1) ?? number(obj.x_max) ?? number(obj.bottom_right_x);
  const y1 = number(obj.y1) ?? number(obj.y_max) ?? number(obj.bottom_right_y);
  if (x0 !== undefined && y0 !== undefined && x1 !== undefined && y1 !== undefined) {
    return scaleCoords(x0, y0, x1, y1, pageW, pageH, alwaysNormalize);
  }

  if (obj.normalizedVertices !== undefined) return boxFromPolygon(obj.normalizedVertices);
  if (obj.vertices !== undefined) return boxFromPolygon(obj.vertices, pageW, pageH, alwaysNormalize);
  if (obj.polygon !== undefined) return boxFromPolygon(obj.polygon, pageW, pageH, alwaysNormalize);

  return null;
};

const KNOWN_TYPES: Readonly<Record<string, string>> = {
  title: "Title",
  doc_title: "Title",
  document_title: "Title",
  section_header: "Section Header",
  section_heading: "Section Header",
  sectionheader: "Section Header",
  heading: "Section Header",
  header: "Header",
  page_header: "Header",
  pageheader: "Header",
  footer: "Footer",
  page_footer: "Footer",
  pagefooter: "Footer",
  page_number: "Page Number",
  pagenumber: "Page Number",
  text: "Text",
  paragraph: "Text",
  textinlinemath: "Text",
  table: "Table",
  tablegroup: "Table",
  table_of_contents: "Table",
  tableofcontents: "Table",
  figure: "Figure",
  figuregroup: "Figure",
  picture: "Figure",
  picturegroup: "Figure",
  image: "Figure",
  chart: "Figure",
  diagram: "Figure",
  list: "List",
  list_group: "List",
  listgroup: "List",
  list_item: "List Item",
  listitem: "List Item",
  key_value: "Key Value",
  key_value_set: "Key Value",
  keyvalue: "Key Value",
  kv: "Key Value",
  form: "Key Value",
  field: "Key Value",
  footnote: "Footnote",
  caption: "Caption",
  formula: "Formula",
  formula_block: "Formula",
  formulablock: "Formula",
  equation: "Formula",
  math: "Formula",
  code: "Code",
  signature: "Signature",
  checkbox: "Checkbox",
  selection_element: "Checkbox",
  comment: "Comment",
  discard: "Discard",
  handwriting: "Handwriting",
  stamp: "Stamp",
  barcode: "Barcode",
  watermark: "Watermark",
};

/** Normalizes any provider's layout block type string to a readable label. */
export const normalizeBlockType = (rawType: string | undefined | null): string => {
  if (rawType === undefined || rawType === null) return "Text";
  const trimmed = rawType.trim();
  if (trimmed.length === 0) return "Text";
  const stripped = trimmed.replace(/^LAYOUT_/i, "");
  if (/^heading[-_\s]?[1-6]$/i.test(stripped)) return "Section Header";
  const key = stripped
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toLowerCase();
  const known = KNOWN_TYPES[key] ?? KNOWN_TYPES[key.replace(/_/g, "")];
  if (known !== undefined) return known;
  return stripped
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
};

const finalize = (
  items: ReadonlyArray<{ readonly type: string; readonly content: string; readonly bbox: LayoutBox | null }>,
): Array<LayoutBlock> =>
  items
    .filter((item) => item.bbox !== null || item.content.trim().length > 0)
    .map((item, index) => ({
      id: `b-${index}`,
      type: normalizeBlockType(item.type),
      content: item.content,
      bbox: item.bbox,
    }));

const textOf = (obj: Json): string =>
  string(obj.content) ?? string(obj.markdown) ?? string(obj.md) ?? string(obj.html) ?? string(obj.text) ?? "";

const extractReducto = (raw: unknown): Array<LayoutBlock> => {
  const outer = record(raw);
  const result = outer.result !== undefined ? record(outer.result) : outer;
  const chunks = array(result.chunks);
  const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];
  for (const chunk of chunks) {
    const blocks = array(record(chunk).blocks);
    for (const block of blocks) {
      const b = record(block);
      const content = textOf(b);
      const bbox = boxFromRect(b.bbox);
      if (content.trim().length === 0 && bbox === null) continue;
      items.push({ type: string(b.type) ?? "Text", content, bbox });
    }
  }
  return finalize(items);
};

interface AzureSpan {
  readonly offset: number;
  readonly length: number;
}

const azureSpans = (obj: Json): Array<AzureSpan> =>
  array(obj.spans).flatMap((s) => {
    const r = record(s);
    const offset = number(r.offset);
    const length = number(r.length);
    return offset !== undefined && length !== undefined ? [{ offset, length }] : [];
  });

const azureUnits = (content: string, indexType: string): ReadonlyArray<string> | null => {
  if (indexType === "utf16CodeUnit") return null;
  if (indexType === "unicodeCodePoint") return Array.from(content);
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(content), (s) => s.segment);
  }
  return Array.from(content);
};

const azureSpanText = (content: string, units: ReadonlyArray<string> | null, spans: ReadonlyArray<AzureSpan>): string =>
  spans
    .map((s) =>
      units === null ? content.slice(s.offset, s.offset + s.length) : units.slice(s.offset, s.offset + s.length).join(""),
    )
    .join("\n")
    .trim();

const azureRegionBox = (obj: Json, pageW?: number, pageH?: number): LayoutBox | null => {
  const regions = array(obj.boundingRegions);
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const region of regions) {
    const box = boxFromPolygon(record(region).polygon, pageW, pageH, true);
    if (box === null) continue;
    x0 = Math.min(x0, box.left);
    y0 = Math.min(y0, box.top);
    x1 = Math.max(x1, box.left + box.width);
    y1 = Math.max(y1, box.top + box.height);
  }
  return Number.isFinite(x0) ? makeBox(x0, y0, x1 - x0, y1 - y0) : null;
};

const spanContained = (span: AzureSpan, containers: ReadonlyArray<AzureSpan>): boolean =>
  containers.some((c) => span.offset >= c.offset && span.offset + span.length <= c.offset + c.length);

const extractAzure = (raw: unknown): Array<LayoutBlock> => {
  const analyzeResult = record(record(raw).analyzeResult);
  const fullContent = string(analyzeResult.content) ?? "";
  const indexType = string(analyzeResult.stringIndexType) ?? "textElements";
  const units = azureUnits(fullContent, indexType);
  const page = record(array(analyzeResult.pages)[0]);
  const pageW = number(page.width);
  const pageH = number(page.height);

  const items: Array<{ offset: number; order: number; type: string; content: string; bbox: LayoutBox | null }> = [];
  const coveredSpans: Array<AzureSpan> = [];
  let order = 0;

  for (const rawTable of array(analyzeResult.tables)) {
    const table = record(rawTable);
    const spans = azureSpans(table);
    const bbox = azureRegionBox(table, pageW, pageH);
    const content = spans.length > 0 ? azureSpanText(fullContent, units, spans) : "";
    if (bbox === null && content.length === 0) continue;
    for (const s of spans) coveredSpans.push(s);
    items.push({ offset: spans[0]?.offset ?? Number.MAX_SAFE_INTEGER, order: order++, type: "Table", content, bbox });
  }

  for (const rawFigure of array(analyzeResult.figures)) {
    const figure = record(rawFigure);
    const spans = azureSpans(figure);
    const bbox = azureRegionBox(figure, pageW, pageH);
    const caption = string(record(figure.caption).content);
    const content = spans.length > 0 ? azureSpanText(fullContent, units, spans) : (caption ?? "");
    if (bbox === null && content.length === 0) continue;
    for (const s of spans) coveredSpans.push(s);
    items.push({ offset: spans[0]?.offset ?? Number.MAX_SAFE_INTEGER, order: order++, type: "Figure", content, bbox });
  }

  for (const rawParagraph of array(analyzeResult.paragraphs)) {
    const paragraph = record(rawParagraph);
    const spans = azureSpans(paragraph);
    if (spans.length > 0 && spans.every((s) => spanContained(s, coveredSpans))) continue;
    const bbox = azureRegionBox(paragraph, pageW, pageH);
    const content = (spans.length > 0 ? azureSpanText(fullContent, units, spans) : undefined) ?? string(paragraph.content) ?? "";
    if (bbox === null && content.trim().length === 0) continue;
    items.push({
      offset: spans[0]?.offset ?? Number.MAX_SAFE_INTEGER,
      order: order++,
      type: string(paragraph.role) ?? "Text",
      content,
      bbox,
    });
  }

  for (const rawFormula of array(analyzeResult.formulas)) {
    const formula = record(rawFormula);
    const spans = azureSpans(formula);
    if (spans.length > 0 && spans.every((s) => spanContained(s, coveredSpans))) continue;
    const bbox = azureRegionBox(formula, pageW, pageH);
    const content = string(formula.value) ?? azureSpanText(fullContent, units, spans);
    if (bbox === null && content.trim().length === 0) continue;
    items.push({ offset: spans[0]?.offset ?? Number.MAX_SAFE_INTEGER, order: order++, type: "Formula", content, bbox });
  }

  items.sort((a, b) => a.offset - b.offset || a.order - b.order);
  return finalize(items);
};

const textractChildIds = (block: Json, type = "CHILD"): ReadonlyArray<string> =>
  array(block.Relationships)
    .map(record)
    .filter((r) => r.Type === type)
    .flatMap((r) => array(r.Ids).flatMap((id) => (typeof id === "string" ? [id] : [])));

const textractBlockText = (block: Json, byId: ReadonlyMap<string, Json>): string => {
  const own = string(block.Text);
  if (own !== undefined && own.trim().length > 0) return own.trim();
  return textractChildIds(block)
    .flatMap((id) => {
      const child = byId.get(id);
      if (child === undefined) return [];
      if (child.BlockType === "SELECTION_ELEMENT") return [child.SelectionStatus === "SELECTED" ? "☒" : "☐"];
      return [textractBlockText(child, byId)];
    })
    .filter((t) => t.length > 0)
    .join(" ");
};

const textractTableHtml = (table: Json, byId: ReadonlyMap<string, Json>): string => {
  const merged = new Map<string, Json>();
  const covered = new Set<string>();
  for (const id of textractChildIds(table, "MERGED_CELL")) {
    const merge = byId.get(id);
    if (merge === undefined) continue;
    const [first, ...rest] = textractChildIds(merge);
    if (first === undefined) continue;
    merged.set(first, merge);
    for (const cell of rest) covered.add(cell);
  }
  const rows = new Map<number, Array<string>>();
  for (const id of textractChildIds(table)) {
    const cell = byId.get(id);
    if (cell === undefined || cell.BlockType !== "CELL" || covered.has(id)) continue;
    const merge = merged.get(id);
    const spanned = merge ?? cell;
    const row = number(cell.RowIndex) ?? 0;
    const span = (name: string) =>
      (number(spanned[name]) ?? 1) > 1 ? ` ${name === "RowSpan" ? "rowspan" : "colspan"}="${number(spanned[name])}"` : "";
    const text =
      merge === undefined
        ? textractBlockText(cell, byId)
        : textractChildIds(merge)
            .flatMap((child) => {
              const b = byId.get(child);
              return b === undefined ? [] : [textractBlockText(b, byId)];
            })
            .filter((part) => part.length > 0)
            .join(" ");
    const cells = rows.get(row) ?? [];
    cells.push(`<td${span("RowSpan")}${span("ColumnSpan")}>${text}</td>`);
    rows.set(row, cells);
  }
  const body = [...rows.entries()].sort(([a], [b]) => a - b).map(([, cells]) => `<tr>${cells.join("")}</tr>`);
  return `<table>${body.join("")}</table>`;
};

const textractBox = (block: Json): LayoutBox | null => {
  const geom = record(block.Geometry);
  return boxFromRect(geom.BoundingBox) ?? boxFromPolygon(geom.Polygon);
};

const isTextractLayout = (block: Json | undefined): block is Json => string(block?.BlockType)?.startsWith("LAYOUT_") === true;

const TEXTRACT_HEADINGS: Readonly<Record<string, string>> = { LAYOUT_TITLE: "# ", LAYOUT_SECTION_HEADER: "## " };

const extractTextract = (raw: unknown): Array<LayoutBlock> => {
  const blocks = array(record(raw).Blocks).map(record);
  if (blocks.length === 0) return [];
  const byId = new Map(blocks.flatMap((b) => (typeof b.Id === "string" ? [[b.Id, b] as const] : [])));
  const tables = blocks.filter((b) => b.BlockType === "TABLE");
  const nested = new Set(
    blocks.filter(isTextractLayout).flatMap((b) => textractChildIds(b).filter((id) => isTextractLayout(byId.get(id)))),
  );
  const page = blocks.find((b) => b.BlockType === "PAGE");
  const fromPage =
    page === undefined
      ? []
      : textractChildIds(page)
          .map((id) => byId.get(id))
          .filter(isTextractLayout);
  const top = (fromPage.length > 0 ? fromPage : blocks.filter(isTextractLayout)).filter((b) => !nested.has(String(b.Id)));

  const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];
  if (top.length > 0) {
    const layoutTables = top.filter((block) => block.BlockType === "LAYOUT_TABLE");
    const tablesByLayout = matchTextractTables(layoutTables, tables);
    for (const block of top) {
      const rawType = string(block.BlockType) ?? "LAYOUT_TEXT";
      if (rawType === "LAYOUT_TABLE") {
        const own = tablesByLayout.get(block);
        const content =
          own === undefined ? textractBlockText(block, byId) : own.map((table) => textractTableHtml(table, byId)).join("\n\n");
        const bbox = textractBox(block) ?? (own?.[0] !== undefined ? textractBox(own[0]) : null);
        items.push({ type: "Table", content, bbox });
      } else if (rawType === "LAYOUT_LIST") {
        const listItems = textractChildIds(block)
          .map((id) => byId.get(id))
          .filter(isTextractLayout);
        const childHasBoxes = listItems.some((item) => textractBox(item) !== null);
        if (childHasBoxes) {
          for (const item of listItems) {
            const text = textractBlockText(item, byId);
            const bbox = textractBox(item);
            if (text.length === 0 && bbox === null) continue;
            items.push({ type: "List Item", content: text.length > 0 ? `- ${text}` : "", bbox });
          }
        } else {
          const content = listItems
            .map((item) => textractBlockText(item, byId))
            .filter((t) => t.length > 0)
            .map((t) => `- ${t}`)
            .join("\n");
          items.push({ type: "List", content, bbox: textractBox(block) });
        }
      } else {
        const text = textractBlockText(block, byId);
        items.push({
          type: rawType,
          content: text.length > 0 ? `${TEXTRACT_HEADINGS[rawType] ?? ""}${text}` : "",
          bbox: textractBox(block),
        });
      }
    }
    for (const block of blocks) {
      if (block.BlockType === "SIGNATURE") {
        items.push({ type: "Signature", content: textractBlockText(block, byId), bbox: textractBox(block) });
      }
    }
    return finalize(items);
  }

  for (const block of blocks) {
    const rawType = string(block.BlockType) ?? "";
    if (rawType === "TABLE") {
      items.push({ type: "Table", content: textractTableHtml(block, byId), bbox: textractBox(block) });
    } else if (rawType === "LINE" || rawType === "SIGNATURE") {
      items.push({
        type: rawType === "SIGNATURE" ? "Signature" : "Text",
        content: textractBlockText(block, byId),
        bbox: textractBox(block),
      });
    }
  }
  return finalize(items);
};

const googleHeading = (type: string | undefined): string => {
  if (type === "title") return "# ";
  const level = /^heading-([1-6])$/.exec(type ?? "")?.[1];
  return level === undefined ? "" : `${"#".repeat(Number(level))} `;
};

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const googleBlocksText = (blocks: ReadonlyArray<unknown>, separator = "\n\n"): string =>
  blocks
    .map((raw) => {
      const b = record(raw);
      if (b.tableBlock !== undefined) return googleTableHtml(record(b.tableBlock));
      if (b.listBlock !== undefined) {
        const list = record(b.listBlock);
        return array(list.listEntries)
          .map((entry, idx) => {
            const t = googleBlocksText(array(record(entry).blocks), " ");
            return t.length === 0 ? "" : `${list.type === "ordered" ? `${idx + 1}.` : "-"} ${t}`;
          })
          .filter(Boolean)
          .join("\n");
      }
      const tb = record(b.textBlock);
      const own = (string(tb.text) ?? "").trim();
      const children = googleBlocksText(array(tb.blocks));
      return [own.length > 0 ? `${googleHeading(string(tb.type))}${own}` : "", children].filter(Boolean).join("\n\n");
    })
    .filter((s) => s.trim().length > 0)
    .join(separator);

const googleTableHtml = (table: Json): string => {
  const rows = (key: string, tag: string) =>
    array(table[key]).map((row) => {
      const cells = array(record(row).cells).map((value) => {
        const cell = record(value);
        const span = (name: string, attr: string) => ((number(cell[name]) ?? 1) > 1 ? ` ${attr}="${number(cell[name])}"` : "");
        const text = escapeHtml(googleBlocksText(array(cell.blocks), " "));
        return `<${tag}${span("rowSpan", "rowspan")}${span("colSpan", "colspan")}>${text}</${tag}>`;
      });
      return `<tr>${cells.join("")}</tr>`;
    });
  const caption = string(table.caption);
  return `<table>${caption ? `<caption>${escapeHtml(caption)}</caption>` : ""}${[...rows("headerRows", "th"), ...rows("bodyRows", "td")].join("")}</table>`;
};

const googleTextAnchor = (fullText: string, layout: Json): string => {
  const segments = array(record(layout.textAnchor).textSegments);
  return segments
    .map((seg) => {
      const s = record(seg);
      const start = Number(s.startIndex ?? 0);
      const end = Number(s.endIndex ?? 0);
      return Number.isFinite(start) && Number.isFinite(end) && end > start ? fullText.slice(start, end) : "";
    })
    .join("")
    .trim();
};

const extractGoogle = (raw: unknown): Array<LayoutBlock> => {
  const doc = record(record(raw).document);
  const fullText = string(doc.text) ?? "";
  const page = record(array(doc.pages)[0]);
  const pageW = number(record(page.dimension).width);
  const pageH = number(record(page.dimension).height);

  const layoutBlocks = array(record(doc.documentLayout).blocks);
  const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];

  const walkLayout = (blocks: ReadonlyArray<unknown>) => {
    for (const rawBlock of blocks) {
      const block = record(rawBlock);
      const bbox = boxFromRect(block.boundingBox, pageW, pageH) ?? boxFromRect(record(block.layout).boundingPoly, pageW, pageH);
      if (block.tableBlock !== undefined) {
        items.push({ type: "Table", content: googleTableHtml(record(block.tableBlock)), bbox });
        continue;
      }
      if (block.listBlock !== undefined) {
        const list = record(block.listBlock);
        const entries = array(list.listEntries);
        const content = entries
          .map((entry, idx) => {
            const t = googleBlocksText(array(record(entry).blocks), " ");
            return t.length === 0 ? "" : `${list.type === "ordered" ? `${idx + 1}.` : "-"} ${t}`;
          })
          .filter(Boolean)
          .join("\n");
        items.push({ type: "List", content, bbox });
        continue;
      }
      if (block.imageBlock !== undefined || block.figureBlock !== undefined) {
        const img = record(block.imageBlock ?? block.figureBlock);
        items.push({ type: "Figure", content: string(img.blobAssetId) ?? string(img.caption) ?? "", bbox });
        continue;
      }
      const tb = record(block.textBlock);
      const own = (string(tb.text) ?? "").trim();
      const rawType = string(tb.type) ?? "paragraph";
      if (own.length > 0 || (bbox !== null && array(tb.blocks).length === 0)) {
        items.push({ type: rawType, content: own.length > 0 ? `${googleHeading(rawType)}${own}` : "", bbox });
      }
      if (array(tb.blocks).length > 0) walkLayout(array(tb.blocks));
    }
  };

  if (layoutBlocks.length > 0) {
    walkLayout(layoutBlocks);
    if (items.some((item) => item.bbox !== null)) return finalize(items);
  }

  const pageItems: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];
  for (const rawTable of array(page.tables)) {
    const layout = record(record(rawTable).layout);
    pageItems.push({
      type: "Table",
      content: googleTextAnchor(fullText, layout),
      bbox: boxFromRect(layout.boundingPoly, pageW, pageH),
    });
  }
  for (const rawPara of array(page.paragraphs).length > 0 ? array(page.paragraphs) : array(page.blocks)) {
    const layout = record(record(rawPara).layout);
    pageItems.push({
      type: "Text",
      content: googleTextAnchor(fullText, layout),
      bbox: boxFromRect(layout.boundingPoly, pageW, pageH),
    });
  }
  for (const rawVis of array(page.visualElements)) {
    const vis = record(rawVis);
    const layout = record(vis.layout);
    pageItems.push({
      type: string(vis.type) ?? "Figure",
      content: googleTextAnchor(fullText, layout),
      bbox: boxFromRect(layout.boundingPoly, pageW, pageH),
    });
  }
  if (pageItems.some((item) => item.bbox !== null)) return finalize(pageItems);
  return finalize(items);
};

const extractExtend = (raw: unknown): Array<LayoutBlock> => {
  const output = record(record(raw).output);
  const chunks = array(output.chunks);
  const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];
  for (const rawChunk of chunks) {
    const chunk = record(rawChunk);
    const chunkMeta = record(chunk.metadata);
    const chunkPage = record(chunkMeta.page);
    const chunkW = number(chunkPage.width) ?? number(chunkMeta.pageWidth);
    const chunkH = number(chunkPage.height) ?? number(chunkMeta.pageHeight);
    for (const rawBlock of array(chunk.blocks)) {
      const block = record(rawBlock);
      const blockMeta = record(block.metadata);
      const blockPage = record(blockMeta.page);
      const pageW = number(blockPage.width) ?? number(blockMeta.pageWidth) ?? chunkW;
      const pageH = number(blockPage.height) ?? number(blockMeta.pageHeight) ?? chunkH;
      const bbox = boxFromRect(block.boundingBox, pageW, pageH) ?? boxFromPolygon(block.polygon, pageW, pageH);
      const content = textOf(block);
      items.push({ type: string(block.type) ?? "Text", content, bbox });
    }
  }
  return finalize(items);
};

const DATALAB_CONTAINERS = new Set(["Document", "Page"]);

const extractDatalab = (raw: unknown): Array<LayoutBlock> => {
  const root = record(raw);
  const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];

  const walkJson = (node: Json, pageW?: number, pageH?: number) => {
    const blockType = string(node.block_type) ?? string(node.type) ?? "";
    let w = pageW;
    let h = pageH;
    if (blockType === "Page" && Array.isArray(node.bbox) && node.bbox.length === 4) {
      const bx1 = number(node.bbox[2]);
      const by1 = number(node.bbox[3]);
      if (bx1 !== undefined && by1 !== undefined && bx1 > 0 && by1 > 0) {
        w = bx1;
        h = by1;
      }
    }
    const children = array(node.children);
    if (DATALAB_CONTAINERS.has(blockType) || (children.length > 0 && textOf(node).trim().length === 0)) {
      for (const child of children) walkJson(record(child), w, h);
      return;
    }
    const bbox = boxFromRect(node.bbox, w, h) ?? boxFromPolygon(node.polygon, w, h);
    const content = textOf(node);
    items.push({ type: blockType || "Text", content, bbox });
  };

  if (root.json !== undefined) {
    walkJson(record(root.json));
    if (items.length > 0) return finalize(items);
  }

  const chunkBlocks = array(record(root.chunks).blocks);
  if (chunkBlocks.length > 0) {
    const pageInfo = record(array(record(root.chunks).page_info)[0]);
    const pageBbox = Array.isArray(pageInfo.bbox) ? pageInfo.bbox : undefined;
    const pageW = pageBbox ? number(pageBbox[2]) : undefined;
    const pageH = pageBbox ? number(pageBbox[3]) : undefined;
    for (const rawBlock of chunkBlocks) {
      const block = record(rawBlock);
      const bbox = boxFromRect(block.bbox, pageW, pageH) ?? boxFromPolygon(block.polygon, pageW, pageH);
      items.push({ type: string(block.block_type) ?? string(block.type) ?? "Text", content: textOf(block), bbox });
    }
  }
  return finalize(items);
};

const extractLlamaParse = (raw: unknown): Array<LayoutBlock> => {
  const root = record(raw);
  const pages = array(record(root.items).pages).length > 0 ? array(record(root.items).pages) : array(root.pages);
  const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];
  for (const rawPage of pages) {
    const page = record(rawPage);
    const pageW = number(page.page_width) ?? number(page.width);
    const pageH = number(page.page_height) ?? number(page.height);
    for (const rawItem of array(page.items)) {
      const item = record(rawItem);
      const bbox = boxFromRect(item.bBox ?? item.bbox, pageW, pageH);
      const content = string(item.md) ?? string(item.value) ?? textOf(item);
      items.push({ type: string(item.type) ?? "Text", content, bbox });
    }
  }
  return finalize(items);
};

const extractPulse = (raw: unknown): Array<LayoutBlock> => {
  const root = record(raw);
  const result = root.result !== undefined ? record(root.result) : root;
  const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];

  const bboxes = result.bounding_boxes;
  if (Array.isArray(bboxes)) {
    for (const entry of bboxes) {
      const b = record(entry);
      const bbox = boxFromRect(b.bbox ?? b.bounding_box ?? b);
      items.push({ type: string(b.type) ?? string(b.label) ?? "Text", content: textOf(b), bbox });
    }
  } else if (typeof bboxes === "object" && bboxes !== null) {
    for (const [type, list] of Object.entries(record(bboxes))) {
      for (const entry of array(list)) {
        if (Array.isArray(entry)) {
          items.push({ type, content: "", bbox: boxFromRect(entry) });
        } else {
          const b = record(entry);
          const bbox = boxFromRect(b.bbox ?? b.bounding_box ?? b);
          items.push({ type: string(b.type) ?? type, content: textOf(b), bbox });
        }
      }
    }
  }

  if (items.length > 0) return finalize(items);
  return extractGeneric(result);
};

const extractCohere = (raw: unknown): Array<LayoutBlock> => {
  const pages = array(record(raw).pages);
  const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];
  for (const rawPage of pages) {
    const page = record(rawPage);
    const pageW = number(page.width);
    const pageH = number(page.height);
    for (const rawBlock of array(page.blocks)) {
      const block = record(rawBlock);
      const kind = string(block.type) ?? "text";
      const body = record(block[kind]);
      const content =
        kind === "text"
          ? (string(body.content) ?? "")
          : kind === "table"
            ? (string(body.html) ?? "")
            : kind === "image"
              ? `![${string(body.description) ?? ""}]()`
              : textOf(block);
      const bbox = boxFromRect(block.bbox ?? block.bounding_box ?? body.bbox, pageW, pageH);
      items.push({ type: kind, content, bbox });
    }
  }
  return finalize(items);
};

const extractMistral = (raw: unknown): Array<LayoutBlock> => {
  const pages = array(record(raw).pages);
  const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];
  for (const rawPage of pages) {
    const page = record(rawPage);
    const dims = record(page.dimensions);
    const pageW = number(dims.width);
    const pageH = number(dims.height);
    for (const rawImg of array(page.images)) {
      const img = record(rawImg);
      const bbox = boxFromRect(img, pageW, pageH, true);
      if (bbox === null) continue;
      items.push({
        type: "Figure",
        content: string(img.image_annotation) ?? string(img.id) ?? "",
        bbox,
      });
    }
  }
  return finalize(items);
};

const extractGeneric = (raw: unknown): Array<LayoutBlock> => {
  const root = record(raw);
  const container = root.result !== undefined ? record(root.result) : root.output !== undefined ? record(root.output) : root;

  const chunks = array(container.chunks);
  if (chunks.length > 0) {
    const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];
    for (const chunk of chunks) {
      for (const rawBlock of array(record(chunk).blocks)) {
        const b = record(rawBlock);
        items.push({
          type: string(b.type) ?? string(b.block_type) ?? "Text",
          content: textOf(b),
          bbox: boxFromRect(b.bbox ?? b.boundingBox ?? b.bounding_box) ?? boxFromPolygon(b.polygon),
        });
      }
    }
    if (items.some((item) => item.bbox !== null)) return finalize(items);
  }

  const direct = array(container.blocks).length > 0 ? array(container.blocks) : array(container.elements);
  if (direct.length > 0) {
    const items = direct.map((rawBlock) => {
      const b = record(rawBlock);
      return {
        type: string(b.type) ?? string(b.block_type) ?? "Text",
        content: textOf(b),
        bbox: boxFromRect(b.bbox ?? b.boundingBox ?? b.bounding_box) ?? boxFromPolygon(b.polygon),
      };
    });
    if (items.some((item) => item.bbox !== null)) return finalize(items);
  }

  const pages = array(container.pages);
  if (pages.length > 0) {
    const items: Array<{ type: string; content: string; bbox: LayoutBox | null }> = [];
    for (const rawPage of pages) {
      const p = record(rawPage);
      const pageW = number(p.width);
      const pageH = number(p.height);
      const pageBlocks = array(p.blocks).length > 0 ? array(p.blocks) : array(p.elements);
      for (const rawBlock of pageBlocks) {
        const b = record(rawBlock);
        items.push({
          type: string(b.type) ?? string(b.block_type) ?? "Text",
          content: textOf(b),
          bbox: boxFromRect(b.bbox ?? b.boundingBox ?? b.bounding_box, pageW, pageH) ?? boxFromPolygon(b.polygon, pageW, pageH),
        });
      }
    }
    if (items.some((item) => item.bbox !== null)) return finalize(items);
  }

  return [];
};

/**
 * Extracts normalized layout blocks (with page bounding boxes in [0, 1]) from a provider's raw response.
 * Returns an empty array when the provider response does not include any layout boxes.
 */
export const extractLayoutBlocks = (provider: string, raw: unknown): Array<LayoutBlock> => {
  if (raw === null || raw === undefined || typeof raw !== "object") return [];
  let blocks: Array<LayoutBlock>;
  switch (provider) {
    case "reducto":
      blocks = extractReducto(raw);
      break;
    case "azure_document_intelligence":
      blocks = extractAzure(raw);
      break;
    case "aws_textract":
      blocks = extractTextract(raw);
      break;
    case "google_document_ai":
      blocks = extractGoogle(raw);
      break;
    case "extend":
      blocks = extractExtend(raw);
      break;
    case "datalab":
      blocks = extractDatalab(raw);
      break;
    case "llamaparse":
      blocks = extractLlamaParse(raw);
      break;
    case "pulse":
      blocks = extractPulse(raw);
      break;
    case "cohere":
      blocks = extractCohere(raw);
      break;
    case "mistral_ocr":
      blocks = extractMistral(raw);
      break;
    default:
      blocks = extractGeneric(raw);
      break;
  }
  if (blocks.length === 0) blocks = extractGeneric(raw);
  return blocks.some((b) => b.bbox !== null) ? blocks : [];
};
