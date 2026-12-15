import DOMPurify from "dompurify";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, type JudgedError, type LayoutBlock, type PageDetail, type PageParse, type Preset, type Run } from "./api.ts";
import { Icon } from "./ax/Icon.tsx";
import { BboxOverlay } from "./BboxOverlay.tsx";
import { colorForBlockType } from "./bboxColors.ts";
import { type HeadToHeadFocus, h2hMatch, h2hQuery, verb } from "./h2h.ts";
import { parseMarkdown, renderMath, wrapRawMath } from "./math.ts";
import { providerName, SHORT_NAMES } from "./names.ts";
import { navigate } from "./router.ts";
import { ShareDialog } from "./Share.tsx";
import { loadSampleRun, SAMPLE_BASE } from "./sampleRun.ts";
import { useZoom, ZoomControls, ZoomImage } from "./ZoomImage.tsx";

type View = "side" | "all";
type Severity = JudgedError["severity"];

const Caret = () => (
  <svg className="caret" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

interface PageStat {
  readonly id: string;
  readonly filename: string;
  readonly index: number;
  readonly pageCount: number;
  readonly imageUrl: string;
  readonly order: number;
  readonly gap: number;
  readonly failed: boolean;
  readonly unscoredFailure: boolean;
  readonly high: number;
  /** A failed sample may have a benchmark score. Other failures are null. */
  readonly scores: Readonly<Record<string, number | null>>;
}

type PageFilter = "all" | "flagged" | "high" | "h2h";
interface PageSort {
  readonly key: string;
  readonly desc: boolean;
}

const FLAG_GAP = 3;
const BLOCKS = "p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,pre,.math-block";
const RANK: Record<Severity, number> = { high: 0, figure_error: 1, medium: 2, low: 3, not_error: 4 };

const isFlagged = (page: PageStat) => page.failed || page.gap >= FLAG_GAP || page.high > 0;
const FILTERS: ReadonlyArray<readonly [PageFilter, string]> = [
  ["all", "All pages"],
  ["flagged", "Flagged"],
  ["high", "High severity"],
];
const inFilter = (filter: PageFilter, h2h: HeadToHeadFocus | null) => (p: PageStat) =>
  filter === "all" ||
  (filter === "flagged" ? isFlagged(p) : filter === "h2h" ? h2h !== null && h2hMatch(h2h, p.scores) : p.high > 0);
const sortValue = (p: PageStat, key: string) => {
  if (key === "order") return p.order;
  if (key === "gap") return p.unscoredFailure ? Number.POSITIVE_INFINITY : p.gap;
  const score = p.scores[key];
  return score === undefined ? -2 : score === null ? -1 : score;
};
const bySort =
  ({ key, desc }: PageSort) =>
  (a: PageStat, b: PageStat) =>
    (sortValue(a, key) - sortValue(b, key)) * (desc ? -1 : 1) || a.order - b.order;
const byScore = (a: PageParse, b: PageParse) => (b.score ?? -1) - (a.score ?? -1);
const flagsOf = (parse: PageParse) =>
  (parse.errors ?? []).filter((e) => e.severity !== "not_error").sort((a, b) => RANK[a.severity] - RANK[b.severity]);
const pageUrl = (base: string, pageId: string, view: View, h2h: HeadToHeadFocus | null = null) => {
  const query = [view === "all" ? "view=all" : "", h2h ? h2hQuery(h2h) : ""].filter(Boolean).join("&");
  return `${base}/p/${pageId}${query ? `?${query}` : ""}`;
};

const pageStats = (run: Run, sample: boolean): ReadonlyArray<PageStat> => {
  const cells = new Map<string, Array<Run["scores"][number]>>();
  for (const cell of run.scores) cells.set(cell.pageId, [...(cells.get(cell.pageId) ?? []), cell]);
  return run.documents
    .flatMap((doc) => doc.pages.map((page) => ({ doc, page })))
    .map(({ doc, page }, order) => {
      const own = cells.get(page.id) ?? [];
      const values = own.flatMap((c) => ((sample || c.status === "succeeded") && c.score !== null ? [c.score] : []));
      return {
        id: page.id,
        filename: doc.filename,
        index: page.index,
        pageCount: doc.pages.length,
        imageUrl: page.imageUrl,
        order,
        gap: values.length > 1 ? Math.max(...values) - Math.min(...values) : 0,
        failed: own.some((c) => c.status === "failed"),
        unscoredFailure: own.some((c) => c.status === "failed" && (!sample || c.score === null)),
        high: own.reduce((n, c) => n + c.high, 0),
        scores: Object.fromEntries(
          own.flatMap(
            (c): Array<[string, number | null]> =>
              c.status === "failed"
                ? [[c.presetId, sample ? c.score : null]]
                : c.status === "succeeded" && c.score !== null
                  ? [[c.presetId, c.score]]
                  : [],
          ),
        ),
      };
    });
};

const useDismiss = (open: boolean, close: () => void) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    addEventListener("mousedown", onDown);
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("mousedown", onDown);
      removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
};

/** Wraps each located excerpt in a numbered mark and returns the marks per flag. */
const markQuotes = (root: HTMLElement, flags: ReadonlyArray<JudgedError>): Array<Array<HTMLElement>> =>
  flags.map((flag, i) => {
    const marks: Array<HTMLElement> = [];
    for (const quote of flag.quotes ?? []) {
      const q = quote.text;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const matches: Array<{ node: Text; at: number }> = [];
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const text = node as Text;
        if (text.parentElement?.closest(".flag-badges,.math-out,.layout-block-empty")) continue;
        for (let at = text.data.indexOf(q); at !== -1; at = text.data.indexOf(q, at + 1)) matches.push({ node: text, at });
      }
      const match = matches[quote.occurrence - 1];
      if (match !== undefined) {
        const { node, at } = match;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + q.length);
        const mark = document.createElement("mark");
        mark.className = `flag ${flag.severity}`;
        range.surroundContents(mark);
        marks.push(mark);
        const block = mark.closest(".table-wrap") ?? mark.closest("table") ?? mark.closest(BLOCKS) ?? mark;
        block.classList.add("flagged");
        if (flag.severity === "high") block.classList.add("flagged-high");
        let badges = block.querySelector(":scope > .flag-badges");
        if (badges === null) {
          badges = document.createElement("span");
          badges.className = "flag-badges";
          block.append(badges);
        }
        if (badges.querySelector(`[data-n="${i + 1}"]`) === null) {
          const badge = document.createElement("span");
          badge.className = `flag-num ${flag.severity}`;
          badge.dataset.n = String(i + 1);
          badge.textContent = String(i + 1);
          badges.append(badge);
        }
      }
    }
    return marks;
  });

const LINK_BLOCKS = "p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,.table-wrap,.math-block";
const WORDS = new WeakMap<Element, ReadonlySet<string>>();
const wordsOf = (text: string): ReadonlySet<string> =>
  new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1));
const overlap = (a: ReadonlySet<string>, b: ReadonlySet<string>) => {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return (2 * shared) / (a.size + b.size);
};

/** Wraps each top-level table in a scroll container so wide tables stay inside their column. */
const wrapTables = (root: HTMLElement) => {
  for (const table of [...root.querySelectorAll<HTMLTableElement>("table")]) {
    if (table.parentElement?.closest("table")) continue;
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    const scroll = document.createElement("div");
    scroll.className = "table-scroll";
    table.before(wrap);
    scroll.append(table);
    wrap.append(scroll);
  }
};

/** Tags the top-level blocks of one output so a hover can find its counterpart in the other column. */
const tagBlocks = (root: HTMLElement, column: number) => {
  for (const el of root.querySelectorAll<HTMLElement>(LINK_BLOCKS)) {
    if (!el.classList.contains("table-wrap") && el.closest("table")) continue;
    if (el.tagName === "P" && el.closest("li,blockquote")) continue;
    if (el.tagName === "LI" && el.querySelector("li")) continue;
    el.classList.add("lb");
    el.dataset.col = String(column);
    WORDS.set(el, wordsOf(el.textContent ?? ""));
  }
};

const LINK_MIN = 0.3;
const linkBlocks = (root: HTMLElement, target: EventTarget | null) => {
  const block = target instanceof Element ? target.closest<HTMLElement>(".lb") : null;
  if (block?.classList.contains("linked")) return;
  for (const el of root.querySelectorAll(".lb.linked")) el.classList.remove("linked");
  const mine = block === null ? undefined : WORDS.get(block);
  if (block === null || mine === undefined) return;
  let match: Element | null = null;
  let top = LINK_MIN;
  for (const other of root.querySelectorAll(`.lb[data-col="${block.dataset.col === "0" ? 1 : 0}"]`)) {
    const score = overlap(mine, WORDS.get(other) ?? new Set());
    if (score >= top) {
      top = score;
      match = other;
    }
  }
  if (match === null) return;
  block.classList.add("linked");
  match.classList.add("linked");
};

const escapeAttr = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const hasLayoutBoxes = (parse: PageParse | undefined): boolean => (parse?.blocks ?? []).some((b) => b.bbox !== null);

/** True when layout blocks cover enough of the parse output to render them directly in reading order. */
const shouldRenderStructuredBlocks = (markdown: string, blocks: ReadonlyArray<LayoutBlock>): boolean => {
  if (!blocks.some((b) => b.bbox !== null)) return false;
  const mdLen = markdown.trim().length;
  if (mdLen === 0) return true;
  const blockLen = blocks.reduce((sum, b) => sum + b.content.trim().length, 0);
  return blockLen >= mdLen * 0.45;
};

const assignBlockAttrs = (el: HTMLElement, block: LayoutBlock) => {
  const color = colorForBlockType(block.type);
  el.dataset.blockId = block.id;
  el.dataset.blockType = block.type;
  el.style.setProperty("--blk-color", color.hex);
  el.style.setProperty("--blk-rgb", color.rgb);
};

/** Links rendered markdown DOM blocks to partial layout blocks (e.g. figure-only providers) via image attrs and word overlap. */
const mapDomToBlocks = (root: HTMLElement, blocks: ReadonlyArray<LayoutBlock>) => {
  const positioned = blocks.filter((b) => b.bbox !== null);
  if (positioned.length === 0) return;

  const domBlocks = [...root.querySelectorAll<HTMLElement>(".lb")];
  const matchedDom = new Set<HTMLElement>();
  const matchedBlocks = new Set<string>();

  // First pass: match image-containing DOM blocks against Figure layout blocks by alt/src or order.
  const imgDomBlocks = domBlocks.filter((el) => el.querySelector("img") !== null);
  const figureBlocks = positioned.filter((b) => b.type === "Figure");
  for (const el of imgDomBlocks) {
    const imgs = [...el.querySelectorAll<HTMLImageElement>("img")];
    const tokens = imgs.flatMap((img) => [img.alt, img.getAttribute("src") ?? ""].filter((s) => s.trim().length > 0));
    const exact = figureBlocks.find(
      (b) =>
        !matchedBlocks.has(b.id) &&
        b.content.trim().length > 0 &&
        tokens.some((t) => t === b.content || t.includes(b.content) || b.content.includes(t)),
    );
    if (exact !== undefined) {
      assignBlockAttrs(el, exact);
      matchedDom.add(el);
      matchedBlocks.add(exact.id);
    }
  }
  const remainingImgDom = imgDomBlocks.filter((el) => !matchedDom.has(el));
  const remainingFigures = figureBlocks.filter((b) => !matchedBlocks.has(b.id));
  for (let i = 0; i < Math.min(remainingImgDom.length, remainingFigures.length); i++) {
    const el = remainingImgDom[i];
    const blk = remainingFigures[i];
    if (el !== undefined && blk !== undefined) {
      assignBlockAttrs(el, blk);
      matchedDom.add(el);
      matchedBlocks.add(blk.id);
    }
  }

  // Second pass: word-overlap matching for remaining text blocks.
  const candidates = positioned
    .filter((b) => !matchedBlocks.has(b.id) && b.content.trim().length > 0)
    .map((b) => ({ block: b, words: wordsOf(b.content) }));
  if (candidates.length === 0) return;
  for (const el of domBlocks) {
    if (matchedDom.has(el)) continue;
    const mine = WORDS.get(el);
    if (mine === undefined || mine.size === 0) continue;
    let bestBlock: LayoutBlock | null = null;
    let top = LINK_MIN;
    for (const c of candidates) {
      const score = overlap(mine, c.words);
      if (score >= top) {
        top = score;
        bestBlock = c.block;
      }
    }
    if (bestBlock !== null) assignBlockAttrs(el, bestBlock);
  }
};

const FlaggedOutput = ({
  markdown,
  blocks,
  flags,
  column,
  hoveredBlockId,
  selectedBlockId,
  scrollTarget,
  onHoverBlock,
  onSelectBlock,
  onFound,
}: {
  readonly markdown: string;
  readonly blocks: ReadonlyArray<LayoutBlock>;
  readonly column: number;
  readonly flags: ReadonlyArray<JudgedError>;
  readonly hoveredBlockId: string | null;
  readonly selectedBlockId: string | null;
  readonly scrollTarget: { readonly id: string; readonly nonce: number } | null;
  readonly onHoverBlock: (blockId: string | null) => void;
  readonly onSelectBlock: (blockId: string) => void;
  readonly onFound: (marks: Array<Array<HTMLElement>>) => void;
}) => {
  const structured = useMemo(() => shouldRenderStructuredBlocks(markdown, blocks), [markdown, blocks]);
  const html = useMemo(() => {
    if (!structured) return DOMPurify.sanitize(parseMarkdown(markdown));
    return blocks
      .map((block) => {
        const color = colorForBlockType(block.type);
        const body =
          block.content.trim().length > 0
            ? DOMPurify.sanitize(parseMarkdown(block.content))
            : `<div class="layout-block-empty">${escapeAttr(block.type)}</div>`;
        const boxAttr = block.bbox !== null ? ` data-block-id="${escapeAttr(block.id)}"` : "";
        return `<div class="layout-block${block.bbox !== null ? " has-box" : ""}"${boxAttr} data-block-type="${escapeAttr(block.type)}" style="--blk-color:${color.hex};--blk-rgb:${color.rgb}"><div class="layout-block-body">${body}</div></div>`;
      })
      .join("");
  }, [structured, markdown, blocks]);
  const ref = useRef<HTMLDivElement>(null);
  const lastHovered = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (ref.current === null) return;
    ref.current.innerHTML = html;
    wrapTables(ref.current);
    wrapRawMath(ref.current);
    tagBlocks(ref.current, column);
    if (!structured && blocks.some((b) => b.bbox !== null)) mapDomToBlocks(ref.current, blocks);
    onFound(markQuotes(ref.current, flags));
    void renderMath(ref.current);
  }, [html, flags, column, onFound, structured, blocks]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-apply hover/selection classes after html resets innerHTML.
  useEffect(() => {
    const root = ref.current;
    if (root === null) return;
    for (const el of root.querySelectorAll<HTMLElement>("[data-block-id]")) {
      const id = el.dataset.blockId ?? null;
      el.classList.toggle("box-hovered", hoveredBlockId !== null && id === hoveredBlockId);
      el.classList.toggle("box-selected", selectedBlockId !== null && id === selectedBlockId);
    }
  }, [hoveredBlockId, selectedBlockId, html]);

  useEffect(() => {
    if (scrollTarget === null || ref.current === null) return;
    const target = ref.current.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(scrollTarget.id)}"]`);
    if (target === null) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("box-pulse");
    const timer = setTimeout(() => target.classList.remove("box-pulse"), 1200);
    return () => clearTimeout(timer);
  }, [scrollTarget]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hover and click map layout blocks to page boxes.
    // biome-ignore lint/a11y/useKeyWithClickEvents: page boxes are also focusable buttons in the overlay.
    <div
      ref={ref}
      className="markdown flagged-output"
      onMouseMove={(e) => {
        const el = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-block-id]") : null;
        const id = el?.dataset.blockId ?? null;
        if (id === lastHovered.current) return;
        lastHovered.current = id;
        onHoverBlock(id);
      }}
      onMouseLeave={() => {
        if (lastHovered.current !== null) {
          lastHovered.current = null;
          onHoverBlock(null);
        }
      }}
      onClick={(e) => {
        if (e.target instanceof Element && e.target.closest("a,button")) return;
        const el = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-block-id]") : null;
        const id = el?.dataset.blockId;
        if (id !== undefined) onSelectBlock(id);
      }}
    />
  );
};

const FlagCard = ({
  flag,
  n,
  marks,
}: {
  readonly flag: JudgedError;
  readonly n: number;
  readonly marks: ReadonlyArray<HTMLElement>;
}) => {
  const [next, setNext] = useState(0);
  const jump = () => {
    marks[next % marks.length]?.scrollIntoView({ behavior: "smooth", block: "center" });
    setNext(next + 1);
  };
  return (
    <div className={`flag-card ${flag.severity}`}>
      <div className="flex" style={{ gap: 8 }}>
        <span className={`flag-num ${flag.severity}`}>{n}</span>
        <span className={`sev ${flag.severity}`}>{flag.severity.toUpperCase()}</span>
        <span className="mono" style={{ fontSize: 13 }}>
          {flag.category}
        </span>
        {marks.length > 0 && (
          <button type="button" className="plain jump" onClick={jump}>
            {(next % marks.length) + 1} of {marks.length} ↓
          </button>
        )}
      </div>
      <p>{flag.description}</p>
    </div>
  );
};

const SeverityCounts = ({ parse }: { readonly parse: PageParse }) => {
  const counts = (["high", "figure_error", "medium", "low"] as const)
    .map((sev) => [sev, flagsOf(parse).filter((f) => f.severity === sev).length] as const)
    .filter(([, n]) => n > 0);
  if (parse.status !== "succeeded") return <span style={{ color: "var(--bad)" }}>Parse failed</span>;
  if (counts.length === 0) return <span>No errors</span>;
  return (
    <span className="flex" style={{ gap: 4 }}>
      {counts.map(([sev, n]) => (
        <span key={sev} className={`sev ${sev}`}>
          {n} {sev.toUpperCase()}
        </span>
      ))}
    </span>
  );
};

const ProviderMenu = ({
  parses,
  current,
  other,
  otherSlot,
  name,
  onPick,
}: {
  readonly parses: ReadonlyArray<PageParse>;
  readonly current: string;
  readonly other: string | undefined;
  readonly otherSlot: string;
  readonly name: (presetId: string) => string;
  readonly onPick: (presetId: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const close = useMemo(() => () => setOpen(false), []);
  const ref = useDismiss(open, close);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button type="button" className="provider-trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="slot">{otherSlot === "B" ? "A" : "B"}</span>
        <span className="clip">{name(current)}</span>
        <Caret />
      </button>
      {open && (
        <div className="popover menu">
          {[...parses].sort(byScore).map((parse) => {
            const taken = parse.presetId === other;
            return (
              <button
                key={parse.presetId}
                type="button"
                className={`menu-row${parse.presetId === current ? " current" : ""}`}
                disabled={taken}
                onClick={() => {
                  onPick(parse.presetId);
                  setOpen(false);
                }}
              >
                <span className="menu-main">
                  <span>
                    {name(parse.presetId)}
                    {parse.presetId === current && " ✓"}
                  </span>
                  <span className="menu-sub">{taken ? `Showing in column ${otherSlot}` : <SeverityCounts parse={parse} />}</span>
                </span>
                <span>{parse.score ?? "–"}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const Score = ({ score, best }: { readonly score: number | null; readonly best: boolean }) => (
  <span className="big-score" style={{ color: best ? "var(--accent)" : "var(--ink)" }}>
    {score ?? "–"}
    <span>/ 10</span>
  </span>
);

const Warning = ({ parse }: { readonly parse: PageParse }) =>
  parse.warning === null ? null : (
    <p className="issues-line clip" style={{ color: "var(--bad)" }} title={parse.warning}>
      ⚠ {parse.warning}
    </p>
  );

const Issues = ({
  parse,
  flags,
  found,
}: {
  readonly parse: PageParse;
  readonly flags: ReadonlyArray<JudgedError>;
  readonly found: ReadonlyArray<ReadonlyArray<HTMLElement>>;
}) => {
  const [open, setOpen] = useState(false);
  const close = useMemo(() => () => setOpen(false), []);
  const ref = useDismiss(open, close);
  if (parse.status !== "succeeded")
    return (
      <p className="issues-line clip" style={{ color: "var(--bad)" }} title={parse.error ?? undefined}>
        {parse.error ?? "Parse failed."}
      </p>
    );
  const counts = (["high", "figure_error", "medium", "low"] as const)
    .map((sev) => [sev, flags.filter((f) => f.severity === sev).length] as const)
    .filter(([, n]) => n > 0);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button type="button" className="issues-line issues-trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
        {counts.length === 0 ? (
          <span style={{ color: "var(--good)" }}>✓ No errors</span>
        ) : (
          counts.map(([sev, n]) => (
            <span key={sev} className={`sev ${sev}`}>
              {n} {sev.toUpperCase()}
            </span>
          ))
        )}
        <span className="issues-more">
          {flags.length === 0 ? "Judge's note" : `${flags.length} issue${flags.length === 1 ? "" : "s"}`} <Caret />
        </span>
      </button>
      <Warning parse={parse} />
      {open && (
        <div className="popover issues-pop">
          {flags.length === 0 ? (
            <p className="reasoning" style={{ margin: 0 }}>
              {parse.reasoning}
            </p>
          ) : (
            <div className="flag-list">
              {flags.map((flag, i) => (
                <FlagCard key={`${flag.category}:${flag.description}`} flag={flag} n={i + 1} marks={found[i] ?? []} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const Column = ({
  column,
  parse,
  best,
  menu,
  focus,
  hoveredBlockId,
  selectedBlockId,
  scrollTarget,
  onHoverBlock,
  onSelectBlock,
}: {
  readonly column: number;
  readonly parse: PageParse;
  readonly best: boolean;
  readonly menu: React.ReactNode;
  /** Index of a flag to scroll to when the column opens. */
  readonly focus: number | null;
  readonly hoveredBlockId: string | null;
  readonly selectedBlockId: string | null;
  readonly scrollTarget: { readonly id: string; readonly nonce: number } | null;
  readonly onHoverBlock: (blockId: string | null) => void;
  readonly onSelectBlock: (blockId: string) => void;
}) => {
  const flags = useMemo(() => flagsOf(parse), [parse]);
  const blocks = useMemo(() => parse.blocks ?? [], [parse.blocks]);
  const [found, setFound] = useState<Array<Array<HTMLElement>>>([]);
  useEffect(() => {
    const marks = focus === null ? undefined : found[focus];
    if (marks === undefined || marks.length === 0) return;
    marks[0]?.scrollIntoView({ behavior: "smooth", block: "center" });
    for (const mark of marks) mark.classList.add("pulse");
    const timer = setTimeout(() => {
      for (const mark of marks) mark.classList.remove("pulse");
    }, 1600);
    return () => clearTimeout(timer);
  }, [focus, found]);
  return (
    <article className="pc-col">
      <div className="pc-col-head">
        <div className="flex" style={{ gap: 16, justifyContent: "space-between" }}>
          <div style={{ flex: 1, minWidth: 0 }}>{menu}</div>
          <Score score={parse.score} best={best} />
        </div>
        <Issues parse={parse} flags={flags} found={found} />
      </div>
      {parse.status === "succeeded" && parse.markdown !== null && (
        <div className="pc-col-body">
          <FlaggedOutput
            markdown={parse.markdown}
            blocks={blocks}
            flags={flags}
            column={column}
            hoveredBlockId={hoveredBlockId}
            selectedBlockId={selectedBlockId}
            scrollTarget={scrollTarget}
            onHoverBlock={onHoverBlock}
            onSelectBlock={onSelectBlock}
            onFound={setFound}
          />
        </div>
      )}
    </article>
  );
};

const DocPicker = ({
  stats,
  rows: sequence,
  current,
  presetIds,
  label,
  filter,
  filters,
  h2h,
  sort,
  onFilter,
  onSort,
  onPick,
}: {
  readonly stats: ReadonlyArray<PageStat>;
  readonly rows: ReadonlyArray<PageStat>;
  readonly current: PageStat;
  readonly presetIds: ReadonlyArray<string>;
  readonly label: (presetId: string) => string;
  readonly filter: PageFilter;
  readonly filters: ReadonlyArray<readonly [PageFilter, string]>;
  readonly h2h: HeadToHeadFocus | null;
  readonly sort: PageSort;
  readonly onFilter: (filter: PageFilter) => void;
  readonly onSort: (sort: PageSort) => void;
  readonly onPick: (pageId: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const close = useMemo(() => () => setOpen(false), []);
  const ref = useDismiss(open, close);
  const needle = query.trim().toLowerCase();
  const rows = sequence.filter((p) => p.filename.toLowerCase().includes(needle)).slice(0, 200);
  const grid = `minmax(0, 1fr) repeat(${presetIds.length}, 64px) 44px`;
  const pick = (id: string | undefined) => {
    if (id === undefined) return;
    setOpen(false);
    onPick(id);
  };
  const head = (key: string, text: string, title?: string) => (
    <button
      type="button"
      className={`plain sort-head${sort.key === key ? " on" : ""}`}
      style={{ justifyContent: key === "order" ? "flex-start" : "flex-end" }}
      title={title}
      onClick={() => onSort({ key, desc: sort.key === key ? !sort.desc : key === "gap" })}
    >
      <span className="clip">{text}</span>
      {sort.key === key && <span aria-hidden="true">{sort.desc ? "↓" : "↑"}</span>}
    </button>
  );
  return (
    <div ref={ref} className="picker-wrap" style={{ minWidth: 0, position: "relative" }}>
      <button type="button" className="picker-trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="clip" title={current.filename}>
          {current.filename}
        </span>
        <span style={{ color: "var(--muted)", flexShrink: 0 }}>p. {current.index + 1}</span>
        <Caret />
      </button>
      {open && (
        <div className="popover picker" style={{ width: `min(${380 + presetIds.length * 72}px, calc(100vw - 32px))` }}>
          <div style={{ padding: 16 }}>
            <input
              className="search"
              placeholder="Search documents"
              value={query}
              // biome-ignore lint/a11y/noAutofocus: the picker opens to type into.
              autoFocus
              onChange={(e) => {
                setQuery(e.target.value);
                setCursor(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") setCursor(Math.min(cursor + 1, rows.length - 1));
                else if (e.key === "ArrowUp") setCursor(Math.max(cursor - 1, 0));
                else if (e.key === "Enter") pick(rows[cursor]?.id);
                else return;
                e.preventDefault();
              }}
            />
            <div className="flex" style={{ gap: 6, marginTop: 12 }}>
              {filters.map(([key, text], i) => (
                <Fragment key={key}>
                  {i > 0 && (
                    <span className="caret" aria-hidden="true">
                      ›
                    </span>
                  )}
                  <button
                    type="button"
                    className={`chip-sm${filter === key ? " on" : ""}`}
                    onClick={() => {
                      onFilter(key);
                      setCursor(0);
                    }}
                  >
                    {text} · {stats.filter(inFilter(key, h2h)).length}
                  </button>
                </Fragment>
              ))}
            </div>
          </div>
          <div className="picker-row picker-head" style={{ gridTemplateColumns: grid }}>
            {head("order", "Document · page")}
            {presetIds.map((id) => (
              <Fragment key={id}>{head(id, label(id), label(id))}</Fragment>
            ))}
            {head("gap", "Gap", "Best score minus worst score")}
          </div>
          <div className="picker-rows">
            {rows.length === 0 && <p style={{ color: "var(--muted)", padding: "12px 16px" }}>No pages match.</p>}
            {rows.map((p, i) => {
              const low = Math.min(...Object.values(p.scores).filter((v): v is number => v !== null));
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`picker-row${p.id === current.id ? " viewing" : ""}${i === cursor ? " cursor" : ""}`}
                  style={{ gridTemplateColumns: grid }}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => pick(p.id)}
                >
                  <span style={{ minWidth: 0 }}>
                    <span className="clip" style={{ display: "block" }} title={p.filename}>
                      {p.filename}
                    </span>
                    <span className="menu-sub">
                      Page {p.index + 1} of {p.pageCount}
                      {p.id === current.id && " · viewing"}
                    </span>
                  </span>
                  {presetIds.map((id) => {
                    const score = p.scores[id];
                    return (
                      <span
                        key={id}
                        className="num"
                        style={{
                          color: score === null ? "var(--bad)" : score === low && p.gap > 0 ? "var(--ink)" : "var(--muted)",
                          textAlign: "right",
                        }}
                      >
                        {score === undefined ? "–" : score === null ? "failed" : score}
                      </span>
                    );
                  })}
                  <span className="num" style={{ textAlign: "right" }}>
                    {p.unscoredFailure ? "–" : p.gap}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="picker-foot">J / K next and previous page in this list · ↑↓ to browse</div>
        </div>
      )}
    </div>
  );
};

const pairKey = (shareId: string) => `parsejudge.pair.${shareId}`;
const loadPair = (shareId: string): ReadonlyArray<string> => {
  try {
    return JSON.parse(localStorage.getItem(pairKey(shareId)) ?? "[]") as Array<string>;
  } catch {
    return [];
  }
};

export const PageCompare = ({
  shareId,
  pageId,
  view,
  h2h,
  sample = false,
}: {
  readonly shareId: string;
  /** The saved sample comparison's inspectable pages instead of a run. */
  readonly sample?: boolean;
  readonly pageId: string;
  readonly view: View;
  /** Head-to-head filter from the URL: the pages where one provider beat, tied or lost to another. */
  readonly h2h: HeadToHeadFocus | null;
}) => {
  const [run, setRun] = useState<Run | null>(null);
  const [sharing, setSharing] = useState(false);
  const [presets, setPresets] = useState<ReadonlyArray<Preset>>([]);
  const [detail, setDetail] = useState<PageDetail | null>(null);
  const [pair, setPair] = useState<ReadonlyArray<string>>(() => loadPair(shareId));
  const [chosenPair, setChosenPair] = useState<ReadonlyArray<string> | null>(null);
  const [samplePages, setSamplePages] = useState<ReadonlyMap<string, PageDetail> | null>(null);
  const [copied, setCopied] = useState(false);
  const zoom = useZoom();
  const base = sample ? SAMPLE_BASE : `/r/${shareId}`;

  useEffect(() => {
    if (sample) {
      loadSampleRun().then((s) => {
        setSamplePages(s.pages);
        setPresets(s.presets);
        setRun(s.run);
      });
      return;
    }
    api.shared(shareId).then(setRun);
    api.presets().then(setPresets);
  }, [shareId, sample]);

  useEffect(() => {
    if (run === null) return;
    if (samplePages !== null) {
      setDetail(samplePages.get(pageId) ?? null);
      return;
    }
    setDetail(null);
    api.page(run.id, pageId).then(setDetail);
  }, [run, pageId, samplePages]);

  const [chosenFilter, setFilter] = useState<PageFilter | null>(null);
  const [pinned, setPinned] = useState(h2h);
  useEffect(() => {
    if (h2h !== null) setPinned(h2h);
  }, [h2h]);
  const [sort, setSort] = useState<PageSort>({ key: "gap", desc: true });
  const [focus, setFocus] = useState<{ readonly presetId: string; readonly flag: number } | null>(null);
  const [overlayMode, setOverlayMode] = useState<string | "off" | null>(null);
  const [hoveredBlock, setHoveredBlock] = useState<{ readonly presetId: string; readonly blockId: string } | null>(null);
  const [selectedBlock, setSelectedBlock] = useState<{ readonly presetId: string; readonly blockId: string } | null>(null);
  const [scrollBlock, setScrollBlock] = useState<{
    readonly presetId: string;
    readonly id: string;
    readonly nonce: number;
  } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page clears focused flag and layout box selection.
  useEffect(() => {
    setFocus(null);
    setHoveredBlock(null);
    setSelectedBlock(null);
    setScrollBlock(null);
  }, [pageId]);

  const stats = useMemo(() => (run === null ? [] : pageStats(run, sample)), [run, sample]);
  const position = stats.findIndex((p) => p.id === pageId);
  const current = stats[position];
  const matchup =
    run !== null && pinned !== null && run.presetIds.includes(pinned.a) && run.presetIds.includes(pinned.b) ? pinned : null;
  const filter =
    chosenFilter === "h2h" && matchup === null
      ? "all"
      : (chosenFilter ??
        (h2h !== null && matchup !== null ? "h2h" : !sample && current !== undefined && isFlagged(current) ? "flagged" : "all"));
  const h2hOn = filter === "h2h" ? matchup : null;
  const sequence = useMemo(() => stats.filter(inFilter(filter, matchup)).sort(bySort(sort)), [stats, filter, matchup, sort]);
  const at = sequence.findIndex((p) => p.id === pageId);
  const prev = at === -1 ? sequence.at(-1) : sequence[at - 1];
  const next = at === -1 ? sequence[0] : sequence[at + 1];
  const go = (id: string | undefined, nextView: View = view, focus: HeadToHeadFocus | null = h2hOn) =>
    id !== undefined && navigate(pageUrl(base, id, nextView, focus));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "j") go(next?.id);
      if (event.key === "k") go(prev?.id);
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const scroller = event.target instanceof Element ? event.target.closest<HTMLElement>(".table-scroll,.pc-col-body") : null;
        if (scroller !== null && scroller.scrollWidth > scroller.clientWidth) return;
      }
      if (event.key === "ArrowLeft") go(stats[position - 1]?.id);
      if (event.key === "ArrowRight") go(stats[position + 1]?.id);
      if (event.key === "=" || event.key === "+") zoom.setZoom(zoom.zoom + 0.25);
      if (event.key === "-") zoom.setZoom(zoom.zoom - 0.25);
      if (event.key === "0") zoom.setZoom(1);
      if (event.key === "Escape") setSelectedBlock(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  if (run === null || current === undefined) return <p style={{ padding: 24 }}>Loading…</p>;

  const presetOf = (id: string) => presets.find((p) => p.id === id);
  const runProviders = run.presetIds.map((id) => presetOf(id)?.provider);
  const runLabel = (id: string) => run.summary?.presets.find((p) => p.presetId === id)?.label ?? id;
  const name = (id: string) => {
    const preset = presetOf(id);
    if (preset === undefined || sample) return runLabel(id);
    const siblings = runProviders.filter((p) => p === preset.provider).length;
    return siblings > 1 ? `${providerName(preset.provider)} · ${preset.mode}` : providerName(preset.provider);
  };
  const short = (id: string) => {
    const preset = presetOf(id);
    if (preset === undefined || sample) return runLabel(id);
    const siblings = runProviders.filter((p) => p === preset.provider).length;
    return siblings > 1 ? preset.mode : (SHORT_NAMES[preset.provider] ?? preset.provider);
  };

  const filters: ReadonlyArray<readonly [PageFilter, string]> =
    matchup === null ? FILTERS : [...FILTERS, ["h2h", `${short(matchup.a)} ${verb(matchup.outcome)} ${short(matchup.b)}`]];
  const filterName = filters.find(([key]) => key === filter)?.[1] ?? "";
  const pickFilter = (f: PageFilter) => {
    setFilter(f);
    history.replaceState(history.state, "", pageUrl(base, pageId, view, f === "h2h" ? matchup : null));
  };

  const parses = detail?.parses ?? [];
  const best = Math.max(...parses.map((p) => p.score ?? -1));
  const ranked = [...parses].sort(byScore);
  const ids = parses.map((p) => p.presetId);
  const shown = h2hOn !== null && chosenPair === null ? [h2hOn.a, h2hOn.b] : pair;
  const a = shown[0] !== undefined && ids.includes(shown[0]) ? shown[0] : ranked[0]?.presetId;
  const b =
    shown[1] !== undefined && ids.includes(shown[1]) && shown[1] !== a
      ? shown[1]
      : ranked.findLast((p) => p.presetId !== a)?.presetId;
  const choose = (slot: 0 | 1, id: string) => {
    const next = slot === 0 ? [id, b ?? ""] : [a ?? "", id];
    setPair(next);
    setChosenPair(next);
    localStorage.setItem(pairKey(shareId), JSON.stringify(next));
  };
  const issues = parses.reduce((n, p) => n + flagsOf(p).length, 0);
  const openSide = (presetId: string, flag: number | null) => {
    const top = ranked[0]?.presetId;
    const other = presetId === top ? ranked[1]?.presetId : top;
    const pairNext = presetId === top ? [presetId, other ?? ""] : [other ?? "", presetId];
    setPair(pairNext);
    setChosenPair(pairNext);
    localStorage.setItem(pairKey(shareId), JSON.stringify(pairNext));
    setFocus(flag === null ? null : { presetId, flag });
    go(pageId, "side");
  };

  const sideSlots = ([a, b] as const)
    .map((id, slot) => ({ slot: slot === 0 ? ("A" as const) : ("B" as const), parse: parses.find((p) => p.presetId === id) }))
    .filter((entry): entry is { readonly slot: "A" | "B"; readonly parse: PageParse } => entry.parse !== undefined);
  const boxedSlots = sideSlots.filter((entry) => hasLayoutBoxes(entry.parse));
  const boxedAll = ranked.filter(hasLayoutBoxes);
  const availableOverlayParses = view === "side" ? boxedSlots.map((s) => s.parse) : boxedAll;
  const activeOverlayParse =
    overlayMode === "off"
      ? null
      : (availableOverlayParses.find((p) => p.presetId === overlayMode) ?? availableOverlayParses[0] ?? null);

  const handleColumnHover = (presetId: string, blockId: string | null) => {
    if (blockId === null) {
      setHoveredBlock((prev) => (prev?.presetId === presetId ? null : prev));
      return;
    }
    setHoveredBlock({ presetId, blockId });
    if (overlayMode !== "off" && availableOverlayParses.some((p) => p.presetId === presetId)) {
      setOverlayMode(presetId);
    }
  };

  const handleColumnSelect = (presetId: string, blockId: string) => {
    const parse = parses.find((p) => p.presetId === presetId);
    const block = parse?.blocks?.find((bl) => bl.id === blockId);
    const same = selectedBlock?.presetId === presetId && selectedBlock.blockId === blockId;
    setSelectedBlock(same ? null : { presetId, blockId });
    if (!same && availableOverlayParses.some((p) => p.presetId === presetId)) {
      setOverlayMode(presetId);
      if (block?.bbox !== null && block?.bbox !== undefined) zoom.scrollToBox(block.bbox);
    }
  };

  const handleOverlaySelect = (presetId: string, blockId: string) => {
    const same = selectedBlock?.presetId === presetId && selectedBlock.blockId === blockId;
    setSelectedBlock(same ? null : { presetId, blockId });
    if (!same) {
      setScrollBlock((prev) => ({ presetId, id: blockId, nonce: (prev?.nonce ?? 0) + 1 }));
    }
  };

  return (
    <div className="pc">
      <header className="pc-header">
        <div className="flex" style={{ gap: 16, minWidth: 0 }}>
          <button
            type="button"
            className="plain"
            style={{ flexShrink: 0 }}
            onClick={() => navigate(sample ? `${SAMPLE_BASE}#pa-inspect-h` : base)}
          >
            {sample ? "‹ Sample comparison" : "ParseJudge"}
          </button>
          <span style={{ color: "var(--faint)" }}>/</span>
          <DocPicker
            stats={stats}
            rows={sequence}
            current={current}
            presetIds={run.presetIds}
            label={short}
            filter={filter}
            filters={filters}
            h2h={matchup}
            sort={sort}
            onFilter={pickFilter}
            onSort={setSort}
            onPick={(id) => go(id)}
          />
        </div>
        <div className="flex" style={{ gap: 12 }}>
          {sequence.length > 0 && (
            <div className="seg">
              <button type="button" aria-label="Previous page in list" disabled={prev === undefined} onClick={() => go(prev?.id)}>
                ‹
              </button>
              <span>{at === -1 ? `${filterName} · ${sequence.length}` : `${filterName} · ${at + 1} of ${sequence.length}`}</span>
              <button type="button" aria-label="Next page in list" disabled={next === undefined} onClick={() => go(next?.id)}>
                ›
              </button>
            </div>
          )}
          <div className="seg toggle">
            {(["side", "all"] as const).map((v) => (
              <button key={v} type="button" className={view === v ? "on" : ""} onClick={() => go(pageId, v)}>
                {v === "side" ? "Side by side" : "Table"}
              </button>
            ))}
          </div>
          <button
            className="btn"
            type="button"
            onClick={() => {
              if (!sample) return setSharing(true);
              navigator.clipboard.writeText(location.href).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            <Icon name="link" />
            <span className="btn-label">{copied ? "Link copied" : sample ? "Copy link" : "Share"}</span>
          </button>
        </div>
      </header>
      {sharing && (
        <ShareDialog
          runId={run.id}
          shareId={run.shareId}
          visibility={run.visibility}
          shareContent={run.shareContent}
          owned={run.owned}
          path={pageUrl("", pageId, view, h2hOn)}
          onClose={() => setSharing(false)}
          onChange={(c) => {
            setRun({ ...run, ...c });
            if (c.shareId !== run.shareId) navigate(pageUrl(`/r/${c.shareId}`, pageId, view, h2hOn));
          }}
        />
      )}
      <div className="split pc-body">
        <aside className={`pc-original${view === "all" ? " narrow" : ""}`}>
          <div className="pc-original-in">
            <div className="pc-original-bar">
              <div className="eyebrow">Original</div>
              <div className="flex" style={{ gap: 8 }}>
                {availableOverlayParses.length > 0 && (
                  <div className="seg toggle bbox-toggle">
                    {view === "side" ? (
                      boxedSlots.map(({ slot, parse }) => (
                        <button
                          key={parse.presetId}
                          type="button"
                          className={activeOverlayParse?.presetId === parse.presetId ? "on" : ""}
                          title={`Show ${name(parse.presetId)} layout boxes`}
                          onClick={() => setOverlayMode(parse.presetId)}
                        >
                          {slot}
                        </button>
                      ))
                    ) : (
                      <button
                        type="button"
                        className={activeOverlayParse !== null ? "on" : ""}
                        title={
                          activeOverlayParse ? `Showing ${name(activeOverlayParse.presetId)} layout boxes` : "Show layout boxes"
                        }
                        onClick={() => setOverlayMode(availableOverlayParses[0]?.presetId ?? null)}
                      >
                        Boxes
                      </button>
                    )}
                    <button
                      type="button"
                      className={overlayMode === "off" ? "on" : ""}
                      title="Hide layout boxes"
                      onClick={() => setOverlayMode("off")}
                    >
                      Off
                    </button>
                  </div>
                )}
                <ZoomControls zoom={zoom.zoom} onZoom={zoom.setZoom} />
              </div>
            </div>
            <ZoomImage
              src={current.imageUrl}
              alt={`${current.filename}, page ${current.index + 1}`}
              state={zoom}
              onBackgroundClick={() => setSelectedBlock(null)}
              overlay={
                activeOverlayParse !== null && (activeOverlayParse.blocks?.length ?? 0) > 0 ? (
                  <BboxOverlay
                    blocks={activeOverlayParse.blocks ?? []}
                    hoveredId={hoveredBlock?.presetId === activeOverlayParse.presetId ? hoveredBlock.blockId : null}
                    selectedId={selectedBlock?.presetId === activeOverlayParse.presetId ? selectedBlock.blockId : null}
                    onHover={(blockId) =>
                      setHoveredBlock(blockId === null ? null : { presetId: activeOverlayParse.presetId, blockId })
                    }
                    onSelect={(blockId) => handleOverlaySelect(activeOverlayParse.presetId, blockId)}
                  />
                ) : undefined
              }
            />
          </div>
        </aside>
        {detail === null && <p style={{ padding: 24 }}>Loading…</p>}
        {detail !== null && view === "side" && (
          // biome-ignore lint/a11y/noStaticElementInteractions: hover only highlights matching blocks.
          <div
            className="pc-cols"
            onMouseMove={(e) => linkBlocks(e.currentTarget, e.target)}
            onMouseLeave={(e) => linkBlocks(e.currentTarget, null)}
          >
            {([a, b] as const).map((id, slot) => {
              const parse = parses.find((p) => p.presetId === id);
              if (parse === undefined) return null;
              return (
                <Column
                  key={parse.presetId}
                  column={slot}
                  focus={focus?.presetId === parse.presetId ? focus.flag : null}
                  parse={parse}
                  best={parse.score === best}
                  hoveredBlockId={hoveredBlock?.presetId === parse.presetId ? hoveredBlock.blockId : null}
                  selectedBlockId={selectedBlock?.presetId === parse.presetId ? selectedBlock.blockId : null}
                  scrollTarget={scrollBlock?.presetId === parse.presetId ? scrollBlock : null}
                  onHoverBlock={(blockId) => handleColumnHover(parse.presetId, blockId)}
                  onSelectBlock={(blockId) => handleColumnSelect(parse.presetId, blockId)}
                  menu={
                    <ProviderMenu
                      parses={parses}
                      current={parse.presetId}
                      other={slot === 0 ? b : a}
                      otherSlot={slot === 0 ? "B" : "A"}
                      name={name}
                      onPick={(next) => choose(slot === 0 ? 0 : 1, next)}
                    />
                  }
                />
              );
            })}
          </div>
        )}
        {detail !== null && view === "all" && (
          <main className="pc-table">
            <div className="flex" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 12, justifyContent: "space-between" }}>
              <div>
                <h2>{sample ? "Every model on this page" : "Every provider on this page"}</h2>
                <p className="reasoning" style={{ margin: "4px 0 0" }}>
                  Scores and issues for every {sample ? "model" : "provider"}. Switch to Side by side to read the outputs.
                </p>
              </div>
              <span style={{ color: "var(--muted)", fontSize: 13 }}>
                {parses.length} {sample ? "models" : "providers"} · {issues} issues
              </span>
            </div>
            <div className="scroll-x">
              <table>
                <thead>
                  <tr>
                    <th>{sample ? "Model" : "Provider"}</th>
                    <th>Score</th>
                    <th>Issues the judge found</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((parse) => {
                    const flags = flagsOf(parse);
                    return (
                      <tr key={parse.presetId}>
                        <td>
                          <button
                            type="button"
                            className="plain"
                            style={{ textAlign: "left" }}
                            onClick={() => openSide(parse.presetId, null)}
                          >
                            <div>
                              {sample
                                ? runLabel(parse.presetId)
                                : providerName(presetOf(parse.presetId)?.provider ?? parse.presetId)}
                            </div>
                            {!sample && <div className="menu-sub">{presetOf(parse.presetId)?.mode}</div>}
                          </button>
                        </td>
                        <td className="table-score" style={{ color: parse.score === best ? "var(--accent)" : undefined }}>
                          {parse.score ?? "–"}
                        </td>
                        <td>
                          <Warning parse={parse} />
                          {parse.status !== "succeeded" ? (
                            <span style={{ color: "var(--bad)" }}>{parse.error ?? "Parse failed."}</span>
                          ) : flags.length === 0 ? (
                            <>
                              <div style={{ color: "var(--good)" }}>✓ No errors</div>
                              <div className="reasoning">{parse.reasoning}</div>
                            </>
                          ) : (
                            flags.map((flag, i) => (
                              <button
                                key={`${flag.category}:${flag.description}`}
                                type="button"
                                className="plain table-flag"
                                title="Show in the output"
                                onClick={() => openSide(parse.presetId, i)}
                              >
                                <span className={`sev ${flag.severity}`}>{flag.severity.toUpperCase()}</span>
                                <div>
                                  <div className="mono" style={{ fontSize: 13 }}>
                                    {flag.category}
                                  </div>
                                  <div>{flag.description}</div>
                                </div>
                              </button>
                            ))
                          )}
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          {parse.status === "succeeded" && (
                            <button type="button" className="btn" onClick={() => openSide(parse.presetId, null)}>
                              Compare →
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </main>
        )}
      </div>
    </div>
  );
};
