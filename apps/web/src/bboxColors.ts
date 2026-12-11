/** Studio-aligned hex color palette for layout block types across all providers. */
export interface BlockColor {
  readonly hex: string;
  readonly rgb: string;
}

const PALETTE = {
  red: { hex: "#ef4444", rgb: "239 68 68" },
  orange: { hex: "#f97316", rgb: "249 115 22" },
  amber: { hex: "#f59e0b", rgb: "245 158 11" },
  yellow: { hex: "#eab308", rgb: "234 179 8" },
  green: { hex: "#22c55e", rgb: "34 197 94" },
  teal: { hex: "#14b8a6", rgb: "20 184 166" },
  cyan: { hex: "#06b6d4", rgb: "6 182 212" },
  sky: { hex: "#0ea5e9", rgb: "14 165 233" },
  blue: { hex: "#3b82f6", rgb: "59 130 246" },
  indigo: { hex: "#6366f1", rgb: "99 102 241" },
  violet: { hex: "#8b5cf6", rgb: "139 92 246" },
  purple: { hex: "#a855f7", rgb: "168 85 247" },
  pink: { hex: "#ec4899", rgb: "236 72 153" },
  rose: { hex: "#f43f5e", rgb: "244 63 94" },
  gray: { hex: "#6b7280", rgb: "107 114 128" },
} as const satisfies Record<string, BlockColor>;

type PaletteKey = keyof typeof PALETTE;

const TYPE_COLOR_KEY: Readonly<Record<string, PaletteKey>> = {
  Header: "orange",
  Footer: "gray",
  Title: "red",
  "Section Header": "red",
  "Page Number": "orange",
  List: "yellow",
  "List Item": "yellow",
  Figure: "purple",
  Table: "green",
  "Key Value": "indigo",
  Text: "amber",
  Comment: "gray",
  Discard: "gray",
  Signature: "blue",
  Formula: "cyan",
  Code: "teal",
  Caption: "pink",
  Footnote: "rose",
  Checkbox: "sky",
  Handwriting: "violet",
  Stamp: "pink",
  Barcode: "teal",
  Watermark: "gray",
};

const FALLBACK_KEYS: ReadonlyArray<PaletteKey> = ["indigo", "teal", "cyan", "purple", "blue", "rose", "orange", "green"];

/** Returns a consistent color for any layout block type, matching Studio's palette. */
export const colorForBlockType = (type: string): BlockColor => {
  const direct = TYPE_COLOR_KEY[type];
  if (direct !== undefined) return PALETTE[direct];
  const lower = type.toLowerCase();
  for (const [label, key] of Object.entries(TYPE_COLOR_KEY)) {
    if (label.toLowerCase() === lower) return PALETTE[key];
  }
  let hash = 0;
  for (let i = 0; i < type.length; i++) hash = (hash * 31 + type.charCodeAt(i)) | 0;
  const fallbackKey = FALLBACK_KEYS[Math.abs(hash) % FALLBACK_KEYS.length] ?? "indigo";
  return PALETTE[fallbackKey];
};
