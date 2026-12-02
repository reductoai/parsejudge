import DOMPurify from "dompurify";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { currentUser } from "./api.ts";
import { Icon } from "./ax/Icon.tsx";
import { parseMarkdown, renderMath, wrapRawMath } from "./math.ts";
import { Go, Shell, SiteBar, SiteFoot } from "./Nav.tsx";
import { usePage } from "./seo.ts";
import "./parsearena.css";

interface ModelSummary {
  readonly id: string;
  readonly label: string;
  readonly provider: string;
  readonly category: "Parser" | "VLM";
  readonly version: string;
  readonly parseDate: string | null;
  readonly samples: number;
  readonly ok: number;
  readonly failed: number;
  readonly mean: number;
  readonly ci95: readonly [number, number];
  readonly median: number | null;
  readonly perfectRate: number;
  readonly lowRate: number;
  readonly listPricePer1k: number | null;
  readonly bySubset: Readonly<Record<string, number>>;
  readonly byIndustry: Readonly<Record<string, number>>;
}

interface SubsetInfo {
  readonly id: string;
  readonly label: string;
  readonly count: number;
}

interface IndustryInfo {
  readonly id: string;
  readonly label: string;
  readonly count: number;
}

interface HeadToHeadRow {
  readonly a: string;
  readonly b: string;
  readonly wins: number;
  readonly ties: number;
  readonly losses: number;
  readonly total: number;
}

interface SummaryData {
  readonly evaluation: string;
  readonly dataset: string;
  readonly datasetName: string;
  readonly datasetVersion: string;
  readonly samples: number;
  readonly inspectableSamples: number;
  readonly finishedAt: string;
  readonly judge: {
    readonly type: string;
    readonly model: string;
    readonly reasoningEffort: string;
    readonly repeats: number;
    readonly promptDate: string;
    readonly tier: string;
  };
  readonly subsets: ReadonlyArray<SubsetInfo>;
  readonly industries: ReadonlyArray<IndustryInfo>;
  readonly models: ReadonlyArray<ModelSummary>;
  readonly headToHead: ReadonlyArray<HeadToHeadRow>;
}

/** Compact per-page score row: [subsetIdx, industryIdx, scoresByModelIdx, inspectableSampleIdOrNull]. */
type CompactPageRow = readonly [number, number, ReadonlyArray<number | null>, string | null];

interface PagesData {
  readonly modelIds: ReadonlyArray<string>;
  readonly subsetIds: ReadonlyArray<string>;
  readonly industryIds: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<CompactPageRow>;
}

interface SampleOutput {
  readonly ok: boolean;
  readonly markdown: string;
  readonly chars?: number;
  readonly truncated?: boolean;
  readonly error: string | null;
}

interface SamplePage {
  readonly id: string;
  readonly subset: string;
  readonly subsetLabel: string;
  readonly industry: string;
  readonly industryLabel: string;
  readonly languages: ReadonlyArray<string>;
  readonly difficulty: number | null;
  readonly visualCondition?: string;
  readonly sourceUrl: string;
  readonly image: string;
  readonly scores: Readonly<Record<string, number | null>>;
  readonly repeats: Readonly<Record<string, ReadonlyArray<number>>>;
  readonly outputs: Readonly<Record<string, SampleOutput>>;
}

type CategoryFilter = "all" | "Parser" | "VLM";
type DatasetTab = "standard" | "esoteric";
type GapThreshold = 0 | 2 | 3 | 5;
type DisagreeView = "pages" | "categories";

const SERIES_PALETTE = [
  "#6b3fa0", // brand plum (Reducto r-1)
  "#2563eb", // cobalt
  "#0f766e", // teal
  "#d97706", // amber
  "#dc2626", // crimson
  "#7c3aed", // violet
  "#0891b2", // cyan
  "#65a30d", // olive
  "#db2777", // rose
  "#4f46e5", // indigo
  "#ca8a04", // gold
  "#059669", // emerald
  "#ea580c", // burnt orange
  "#475569", // slate
];

const fmtDate = (d: string | null) => {
  if (!d) return "–";
  if (/^\d{8}$/.test(d)) return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  return d;
};

const fmtPct = (v: number) => `${(v * 100).toFixed(1)}%`;

const fmtPrice = (per1k: number | null) => {
  if (per1k === null) return "–";
  return `$${per1k < 10 ? Math.round(per1k * 100) / 100 : Math.round(per1k)}`;
};

const shortModelLabel = (m: ModelSummary) => {
  const map: Record<string, string> = {
    gemini_4_hydrogen_low: "Gemini 4 Hydrogen",
    gemini_3_8_flash_medium: "Gemini 3.8 Flash",
    "reducto-r1": "Reducto r-1",
    gpt_6_sol_low: "GPT-6 Sol",
    datalab_accurate: "Datalab Accurate",
    "reducto-r1-mini": "Reducto r-1 mini",
    google_document_ai_layout_v1_6: "Google DocAI",
    mistral_ocr41_blocks: "Mistral OCR 4.1",
    llamaparse_agentic: "LlamaParse",
    extend_performance_v2_1_0: "Extend Perf",
    databricks_ai_parse_v2: "Databricks v2",
    cohere_parse_v5: "Cohere v5",
    azure_document_intelligence_default: "Azure DocAI",
    aws_textract_textractor: "AWS Textract",
  };
  return map[m.id] ?? m.label;
};

const shortSubsetLabel = (s: SubsetInfo) => {
  const map: Record<string, string> = {
    table: "Tables",
    simple: "Text",
    chart: "Charts",
    handwriting: "Handwriting",
    chem_code_eq: "Math/Code",
    noisy: "Noisy",
  };
  return map[s.id] ?? s.label;
};

const scoreTone = (s: number | null) => {
  if (s === null) return "low";
  if (s >= 8.5) return "good";
  if (s >= 6.5) return "mid";
  return "low";
};

const medianOf = (nums: ReadonlyArray<number>): number | null => {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? null) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
};

interface ComputedModelRow {
  readonly model: ModelSummary;
  readonly modelIdx: number;
  readonly color: string;
  readonly sliceMean: number;
  readonly sliceMedian: number | null;
  readonly slicePerfectRate: number;
  readonly sliceLowRate: number;
  readonly sliceCount: number;
}

interface DisagreePageItem {
  readonly pageIdx: number;
  readonly subsetId: string;
  readonly subsetLabel: string;
  readonly industryId: string;
  readonly industryLabel: string;
  readonly inspectableId: string | null;
  readonly scores: ReadonlyArray<{
    readonly modelId: string;
    readonly label: string;
    readonly color: string;
    readonly score: number;
  }>;
  readonly min: number;
  readonly max: number;
  readonly gap: number;
  readonly bestId: string;
  readonly worstId: string;
}

const cellBreaks = (html: string) =>
  html.replace(
    /(<t[dh]\b[^>]*>)([\s\S]*?)(?=<\/t[dh]>)/gi,
    (_, open: string, body: string) =>
      open + body.replace(/(\S)\n(?=[^\s<])|([^\s>])\n(?=<(?!\/?(?:t[dhr]|table|thead|tbody|tfoot)\b)[a-z])/g, "$1$2<br>"),
  );

const preprocessParserMarkdown = (md: string) =>
  md
    .replace(/<checked\s*\/?>/gi, "☑ ")
    .replace(/<unchecked\s*\/?>/gi, "☐ ")
    .replace(/!\[([^\]]*)\]\((?!https?:\/\/)[^)]*\)/g, (_, alt: string) => (alt.trim() ? `[Figure: ${alt.trim()}]` : "[Figure]"))
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const m = /\balt=(?:"([^"]*)"|'([^']*)')/i.exec(tag);
      const alt = (m?.[1] ?? m?.[2] ?? "").trim();
      return alt ? `[Figure: ${alt}]` : "[Figure]";
    });

const RenderedMarkdown = ({ md }: { readonly md: string }) => {
  const html = useMemo(
    () =>
      DOMPurify.sanitize(cellBreaks(parseMarkdown(preprocessParserMarkdown(md || "*(empty output)*"))), {
        FORBID_TAGS: ["img"],
      }),
    [md],
  );
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current === null) return;
    ref.current.innerHTML = html;
    wrapRawMath(ref.current);
    void renderMath(ref.current);
  }, [html]);
  return <div ref={ref} className="pa-md" />;
};

export const ParseArena = () => {
  usePage("parsearena");
  const user = currentUser();
  const [datasetTab, setDatasetTab] = useState<DatasetTab>("standard");
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [pagesData, setPagesData] = useState<PagesData | null>(null);
  const [samples, setSamples] = useState<ReadonlyArray<SamplePage>>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters applied consistently across rankings, charts, H2H, and disagreement
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [industryFilter, setIndustryFilter] = useState<string>("all");
  const [subsetFilter, setSubsetFilter] = useState<string>("all");

  // Checkbox selection for detailed report graphs, H2H, and disagreement (top 5 preselected)
  const [selectedIds, setSelectedIds] = useState<ReadonlyArray<string>>([]);

  // Direct 2-provider H2H pair
  const [h2hA, setH2hA] = useState<string>("");
  const [h2hB, setH2hB] = useState<string>("");

  // Where providers disagree controls
  const [gapThreshold, setGapThreshold] = useState<GapThreshold>(0);
  const [disagreeView, setDisagreeView] = useState<DisagreeView>("pages");
  const [hoveredPage, setHoveredPage] = useState<DisagreePageItem | null>(null);

  // Output inspector (below overview charts)
  const [inspectSubset, setInspectSubset] = useState<string>("all");
  const [sampleId, setSampleId] = useState<string>("");
  const [modelA, setModelA] = useState<string>("");
  const [modelB, setModelB] = useState<string>("");
  const [rawA, setRawA] = useState(false);
  const [rawB, setRawB] = useState(false);
  const inspectorRef = useRef<HTMLElement>(null);

  useEffect(() => {
    Promise.all([
      fetch("/parsearena-data/summary.json").then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<SummaryData>;
      }),
      fetch("/parsearena-data/pages.json")
        .then((r) => (r.ok ? (r.json() as Promise<PagesData>) : null))
        .catch(() => null),
      fetch("/parsearena-data/samples.json")
        .then((r) => (r.ok ? (r.json() as Promise<ReadonlyArray<SamplePage>>) : []))
        .catch(() => []),
    ])
      .then(([sum, pgs, smps]) => {
        setSummary(sum);
        setPagesData(pgs);
        setSamples(smps);
        if (smps[0]) setSampleId(smps[0].id);

        // Preselect top 5 models overall for detailed comparisons
        const top5 = sum.models.slice(0, 5).map((m) => m.id);
        setSelectedIds(top5);

        const reducto = sum.models.find((m) => m.provider === "Reducto")?.id ?? sum.models[0]?.id ?? "";
        const second =
          sum.models.find((m) => m.id !== reducto && top5.includes(m.id))?.id ??
          sum.models.find((m) => m.id !== reducto)?.id ??
          "";
        setH2hA(reducto);
        setH2hB(second);
        setModelA(reducto);
        setModelB(second);
      })
      .catch((e) => setLoadError(String(e)));
  }, []);

  // Deterministic series color per model (Reducto r-1 always brand plum)
  const colorById = useMemo(() => {
    const map = new Map<string, string>();
    if (!summary) return map;
    map.set("reducto-r1", SERIES_PALETTE[0] ?? "#6b3fa0");
    let idx = 1;
    for (const m of summary.models) {
      if (map.has(m.id)) continue;
      map.set(m.id, SERIES_PALETTE[idx % SERIES_PALETTE.length] ?? "#475569");
      idx++;
    }
    return map;
  }, [summary]);

  const modelIdxById = useMemo(() => {
    const map = new Map<string, number>();
    if (!summary) return map;
    for (let i = 0; i < summary.models.length; i++) {
      const m = summary.models[i];
      if (m) map.set(m.id, i);
    }
    return map;
  }, [summary]);

  const subsetByIdx = useMemo(() => summary?.subsets ?? [], [summary]);
  const industryByIdx = useMemo(() => summary?.industries ?? [], [summary]);

  // Active filtered pages from pages.json (supports combined Industry × Document type!)
  const activePages = useMemo(() => {
    if (!pagesData || !summary) return [] as ReadonlyArray<CompactPageRow>;
    const subIdx = subsetFilter === "all" ? -1 : pagesData.subsetIds.indexOf(subsetFilter);
    const indIdx = industryFilter === "all" ? -1 : pagesData.industryIds.indexOf(industryFilter);
    return pagesData.rows.filter((r) => (subIdx === -1 || r[0] === subIdx) && (indIdx === -1 || r[1] === indIdx));
  }, [pagesData, summary, subsetFilter, industryFilter]);

  const isFiltered = subsetFilter !== "all" || industryFilter !== "all";
  const activePageCount = pagesData ? activePages.length : (summary?.samples ?? 0);

  // Compute full leaderboard rows on the active Industry × Document Type slice
  const rankedRows = useMemo<ReadonlyArray<ComputedModelRow>>(() => {
    if (!summary) return [];
    const base = summary.models.filter((m) => category === "all" || m.category === category);
    const rows = base.map((m) => {
      const mi = modelIdxById.get(m.id) ?? 0;
      const color = colorById.get(m.id) ?? "#475569";
      if (!pagesData || !isFiltered) {
        return {
          model: m,
          modelIdx: mi,
          color,
          sliceMean: m.mean,
          sliceMedian: m.median,
          slicePerfectRate: m.perfectRate,
          sliceLowRate: m.lowRate,
          sliceCount: m.samples,
        };
      }
      const vals: number[] = [];
      let perfect = 0;
      let low = 0;
      for (const r of activePages) {
        const v = r[2][mi];
        if (v !== null && v !== undefined) {
          vals.push(v);
          if (v >= 9.5) perfect++;
          if (v < 7.0) low++;
        }
      }
      const mean = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      return {
        model: m,
        modelIdx: mi,
        color,
        sliceMean: mean,
        sliceMedian: medianOf(vals),
        slicePerfectRate: vals.length > 0 ? perfect / vals.length : 0,
        sliceLowRate: vals.length > 0 ? low / vals.length : 0,
        sliceCount: vals.length,
      };
    });
    return rows.sort((a, b) => b.sliceMean - a.sliceMean);
  }, [summary, category, modelIdxById, colorById, pagesData, isFiltered, activePages]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Checked rows (respecting current ranking order + category filter)
  const checkedRows = useMemo(() => rankedRows.filter((r) => selectedSet.has(r.model.id)), [rankedRows, selectedSet]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // Compute Head-to-Head matrix on activePages for checkedRows
  const h2hMatrix = useMemo(() => {
    const out = new Map<string, { wins: number; ties: number; losses: number; total: number; diffSum: number }>();
    if (!pagesData || checkedRows.length < 2) return out;
    for (let i = 0; i < checkedRows.length; i++) {
      for (let j = 0; j < checkedRows.length; j++) {
        if (i === j) continue;
        const a = checkedRows[i];
        const b = checkedRows[j];
        if (!a || !b) continue;
        let wins = 0;
        let ties = 0;
        let losses = 0;
        let diffSum = 0;
        for (const r of activePages) {
          const sa = r[2][a.modelIdx];
          const sb = r[2][b.modelIdx];
          if (sa === null || sa === undefined || sb === null || sb === undefined) continue;
          diffSum += sa - sb;
          if (Math.abs(sa - sb) < 0.05) ties++;
          else if (sa > sb) wins++;
          else losses++;
        }
        out.set(`${a.model.id}::${b.model.id}`, { wins, ties, losses, total: wins + ties + losses, diffSum });
      }
    }
    return out;
  }, [pagesData, checkedRows, activePages]);

  const h2hEligibleModels = useMemo(() => rankedRows.map((r) => r.model), [rankedRows]);
  const effectiveH2hA = useMemo(
    () => (h2hEligibleModels.some((m) => m.id === h2hA) ? h2hA : (h2hEligibleModels[0]?.id ?? "")),
    [h2hEligibleModels, h2hA],
  );
  const effectiveH2hB = useMemo(() => {
    if (h2hEligibleModels.some((m) => m.id === h2hB)) return h2hB;
    return h2hEligibleModels.find((m) => m.id !== effectiveH2hA)?.id ?? effectiveH2hA;
  }, [h2hEligibleModels, h2hB, effectiveH2hA]);

  // Direct 2-provider H2H calculation (respecting active model type and slice filters)
  const directH2H = useMemo(() => {
    if (!pagesData || !effectiveH2hA || !effectiveH2hB || effectiveH2hA === effectiveH2hB) return null;
    const ia = modelIdxById.get(effectiveH2hA);
    const ib = modelIdxById.get(effectiveH2hB);
    if (ia === undefined || ib === undefined) return null;
    let wins = 0;
    let ties = 0;
    let losses = 0;
    let diffSum = 0;
    for (const r of activePages) {
      const sa = r[2][ia];
      const sb = r[2][ib];
      if (sa === null || sa === undefined || sb === null || sb === undefined) continue;
      diffSum += sa - sb;
      if (Math.abs(sa - sb) < 0.05) ties++;
      else if (sa > sb) wins++;
      else losses++;
    }
    const total = wins + ties + losses;
    return { wins, ties, losses, total, meanDiff: total > 0 ? diffSum / total : 0 };
  }, [pagesData, effectiveH2hA, effectiveH2hB, modelIdxById, activePages]);

  // Per-document-type scores for checked models (respecting industryFilter)
  const docTypeSeries = useMemo(() => {
    if (!summary || !pagesData || checkedRows.length === 0) return [];
    const indIdx = industryFilter === "all" ? -1 : pagesData.industryIds.indexOf(industryFilter);
    return summary.subsets.map((sub, si) => {
      const slice = pagesData.rows.filter((r) => r[0] === si && (indIdx === -1 || r[1] === indIdx));
      const means = checkedRows.map((row) => {
        const vals: number[] = [];
        for (const r of slice) {
          const v = r[2][row.modelIdx];
          if (v !== null && v !== undefined) vals.push(v);
        }
        const mean = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        return { modelId: row.model.id, label: shortModelLabel(row.model), color: row.color, mean };
      });
      return { subset: sub, count: slice.length, means };
    });
  }, [summary, pagesData, checkedRows, industryFilter]);

  // Where providers disagree: compute per-page gaps for checked models on activePages
  const disagreeData = useMemo(() => {
    if (!pagesData || checkedRows.length < 2)
      return {
        all: [] as ReadonlyArray<DisagreePageItem>,
        filtered: [] as ReadonlyArray<DisagreePageItem>,
        bySubset: [] as ReadonlyArray<{ label: string; count: number; meanGap: number; wideShare: number }>,
      };
    const items: DisagreePageItem[] = [];
    const subsetAgg = new Map<string, { label: string; count: number; gapSum: number; wide: number }>();

    const wideCutoff = gapThreshold > 0 ? gapThreshold : 2;
    activePages.forEach((r, idx) => {
      const subInfo = subsetByIdx[r[0]];
      const indInfo = industryByIdx[r[1]];
      if (!subInfo || !indInfo) return;
      const sc: Array<{ modelId: string; label: string; color: string; score: number }> = [];
      for (const row of checkedRows) {
        const v = r[2][row.modelIdx];
        if (v !== null && v !== undefined) {
          sc.push({ modelId: row.model.id, label: shortModelLabel(row.model), color: row.color, score: v });
        }
      }
      if (sc.length < 2) return;
      sc.sort((a, b) => b.score - a.score);
      const best = sc[0];
      const worst = sc[sc.length - 1];
      if (!best || !worst) return;
      const gap = best.score - worst.score;
      const item: DisagreePageItem = {
        pageIdx: idx,
        subsetId: subInfo.id,
        subsetLabel: subInfo.label,
        industryId: indInfo.id,
        industryLabel: indInfo.label,
        inspectableId: r[3],
        scores: sc,
        min: worst.score,
        max: best.score,
        gap,
        bestId: best.modelId,
        worstId: worst.modelId,
      };
      items.push(item);

      const prev = subsetAgg.get(subInfo.id) ?? { label: subInfo.label, count: 0, gapSum: 0, wide: 0 };
      prev.count += 1;
      prev.gapSum += gap;
      if (gap >= wideCutoff) prev.wide += 1;
      subsetAgg.set(subInfo.id, prev);
    });

    items.sort((a, b) => b.gap - a.gap);
    const filtered = gapThreshold === 0 ? items : items.filter((x) => x.gap >= gapThreshold);
    const bySubset = [...subsetAgg.values()]
      .map((v) => ({
        label: v.label,
        count: v.count,
        meanGap: v.count > 0 ? v.gapSum / v.count : 0,
        wideShare: v.count > 0 ? v.wide / v.count : 0,
      }))
      .sort((a, b) => b.meanGap - a.meanGap);
    return { all: items, filtered, bySubset };
  }, [pagesData, checkedRows, activePages, subsetByIdx, industryByIdx, gapThreshold]);

  // Top inspectable disagreement pages so users can click straight into the Output Inspector
  const topInspectableDisagreements = useMemo(
    () => disagreeData.filtered.filter((x) => x.inspectableId !== null).slice(0, 6),
    [disagreeData],
  );

  // Output inspector state
  const filteredSamples = useMemo(
    () => (inspectSubset === "all" ? samples : samples.filter((s) => s.subset === inspectSubset)),
    [samples, inspectSubset],
  );

  const currentSample = useMemo(
    () => filteredSamples.find((s) => s.id === sampleId) ?? filteredSamples[0] ?? null,
    [filteredSamples, sampleId],
  );

  const jumpToInspectModel = (id: string) => {
    setModelA(id);
    if (modelB === id && summary) {
      const other = summary.models.find((m) => m.id !== id)?.id;
      if (other) setModelB(other);
    }
    inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    inspectorRef.current?.focus({ preventScroll: true });
  };

  const jumpToInspectPage = (id: string, bestId?: string, worstId?: string) => {
    setInspectSubset("all");
    setSampleId(id);
    if (bestId) setModelA(bestId);
    if (worstId && worstId !== bestId) setModelB(worstId);
    inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    inspectorRef.current?.focus({ preventScroll: true });
  };

  const outA = currentSample?.outputs[modelA] ?? null;
  const outB = currentSample?.outputs[modelB] ?? null;
  const scoreA = currentSample?.scores[modelA] ?? null;
  const scoreB = currentSample?.scores[modelB] ?? null;
  const repeatsA = currentSample?.repeats[modelA] ?? [];
  const repeatsB = currentSample?.repeats[modelB] ?? [];

  const activeSliceLabel = useMemo(() => {
    const parts: string[] = [];
    if (industryFilter !== "all") {
      parts.push(summary?.industries.find((i) => i.id === industryFilter)?.label ?? industryFilter);
    }
    if (subsetFilter !== "all") {
      parts.push(summary?.subsets.find((s) => s.id === subsetFilter)?.label ?? subsetFilter);
    }
    return parts.length > 0 ? parts.join(" · ") : "All 2,000 pages";
  }, [industryFilter, subsetFilter, summary]);

  // Price scatter points (only checked models that have a published $/1k price — never invent prices!)
  const pricedChecked = useMemo(
    () => checkedRows.filter((r) => r.model.listPricePer1k !== null && r.model.listPricePer1k > 0),
    [checkedRows],
  );
  const unpricedChecked = useMemo(
    () => checkedRows.filter((r) => r.model.listPricePer1k === null || r.model.listPricePer1k <= 0),
    [checkedRows],
  );

  return (
    <Shell topbar={<SiteBar user={user} active="examples" />} label="ParseArena example">
      <main className="page pa-page">
        {/* Dataset switcher: keeps Esoteric / Community PDFs cleanly separate */}
        <div className="pa-dataset-tabs" role="tablist" aria-label="Dataset collection">
          <button
            type="button"
            role="tab"
            aria-selected={datasetTab === "standard"}
            className={`pa-ds-tab${datasetTab === "standard" ? " is-active" : ""}`}
            onClick={() => setDatasetTab("standard")}
          >
            Standard 2,000-page dataset
            <span className="pa-ds-badge">ParseArena v3</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={datasetTab === "esoteric"}
            className={`pa-ds-tab${datasetTab === "esoteric" ? " is-active" : ""}`}
            onClick={() => setDatasetTab("esoteric")}
          >
            Esoteric PDFs
            <span className="pa-ds-badge muted">Separate collection</span>
          </button>
        </div>

        {datasetTab === "esoteric" ? (
          <section className="rp-card pa-esoteric-panel">
            <div className="pa-eyebrow">Community collection · Kept separate</div>
            <h1 className="pa-title">Esoteric PDFs collection</h1>
            <p className="pa-lede">
              Unusual, community-submitted, and adversarial PDFs live separately from the enterprise ParseArena v3 reference
              dataset so rankings on standard business documents stay clean and comparable.
            </p>
            <div className="pa-esoteric-actions">
              <button type="button" className="btn primary" onClick={() => setDatasetTab("standard")}>
                <span className="btn-label">Back to standard 2,000-page dataset</span>
                <Icon name="arrow-right" />
              </button>
              <Go className="btn" to="/">
                <span className="btn-label">Test your own documents</span>
              </Go>
            </div>
          </section>
        ) : (
          <>
            <header className="pa-head">
              <div>
                <div className="pa-eyebrow">Example dataset · ParseArena v3</div>
                <h1 className="pa-title">ParseArena v3: 2,000-page example comparison</h1>
                <p className="pa-lede">
                  Explore saved results comparing {summary ? summary.models.length : 14} document parsers and vision LLMs on the
                  same 2,000-page public dataset across 6 document types and 7 industries—no upload or API keys needed. Check or
                  uncheck models below to update all comparison charts at once.
                </p>
                {summary && (
                  <div className="pa-meta-strip">
                    <span className="pa-pill">Dataset: ParseArena v3 ({summary.dataset})</span>
                    <span className="pa-pill">Evaluated: {summary.finishedAt.slice(0, 10)}</span>
                    <span className="pa-pill">
                      Judge: {summary.judge.model} ({summary.judge.reasoningEffort}, {summary.judge.repeats}×)
                    </span>
                    <span className="pa-pill">Ongoing reference leaderboard</span>
                  </div>
                )}
              </div>
              <div className="pa-head-actions">
                <Go to="/" className="pa-cta">
                  Test your own documents →
                </Go>
                <Go to="/methodology" className="pa-cta pa-cta-secondary">
                  Read methodology
                </Go>
              </div>
            </header>

            {loadError && (
              <div className="pa-error" role="alert">
                Could not load ParseArena summary data: {loadError}
              </div>
            )}

            {summary && (
              <>
                <section className="pa-overview" aria-label="About this dataset and scoring">
                  <div className="pa-overview-item">
                    <strong>What was tested</strong>
                    <p>
                      {summary.samples.toLocaleString("en-US")} single-page public PDFs (1,242 source documents) spanning tables
                      (810), text &amp; layouts (400), charts (290), handwriting (215), math/code/chem (175), and noisy scans
                      (110) across 7 industries. Pre-scored offline beyond the 1,000-page upload limit; no private customer files.
                    </p>
                  </div>
                  <div className="pa-overview-item">
                    <strong>How scoring differs from live ParseJudge runs</strong>
                    <p>
                      Every page is judged blind 1–10 against its 200-DPI image by {summary.judge.model} (
                      {summary.judge.reasoningEffort} reasoning, {summary.judge.repeats} repeats; mean + 95% bootstrap CI). Failed
                      parses are scored as empty output and flagged below. Live ParseJudge runs on your own documents use{" "}
                      <code>compare-v4</code> (<code>gpt-6.1-sol</code>, 1×)—kept separate so judge protocols are never mixed.
                    </p>
                  </div>
                </section>

                {/* Consistent Industry × Document type × Model type filters */}
                <section className="pa-filter-bar" aria-label="Filter results by industry, document type, and model class">
                  <div className="pa-filter-group">
                    <label className="pa-filter-label" htmlFor="paIndustry">
                      Industry
                    </label>
                    <select
                      id="paIndustry"
                      className="pa-select"
                      value={industryFilter}
                      onChange={(e) => setIndustryFilter(e.target.value)}
                    >
                      <option value="all">All industries ({summary.samples.toLocaleString("en-US")})</option>
                      {summary.industries.map((ind) => (
                        <option key={ind.id} value={ind.id}>
                          {ind.label} ({ind.count})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="pa-filter-group">
                    <label className="pa-filter-label" htmlFor="paSubset">
                      Document type
                    </label>
                    <select
                      id="paSubset"
                      className="pa-select"
                      value={subsetFilter}
                      onChange={(e) => setSubsetFilter(e.target.value)}
                    >
                      <option value="all">All document types ({summary.samples.toLocaleString("en-US")})</option>
                      {summary.subsets.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {sub.label} ({sub.count})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="pa-filter-group">
                    <span className="pa-filter-label">Model type</span>
                    <div className="pa-seg" role="tablist" aria-label="Model category">
                      {(
                        [
                          ["all", "All models"],
                          ["Parser", "Parsers"],
                          ["VLM", "Vision LLMs"],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          role="tab"
                          aria-selected={category === val}
                          className={`pa-seg-btn${category === val ? " is-active" : ""}`}
                          onClick={() => setCategory(val)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pa-filter-status">
                    <span className="pa-pill">
                      {activePageCount.toLocaleString("en-US")} pages · {activeSliceLabel}
                    </span>
                    {(isFiltered || category !== "all") && (
                      <button
                        type="button"
                        className="pa-link-btn"
                        onClick={() => {
                          setIndustryFilter("all");
                          setSubsetFilter("all");
                          setCategory("all");
                        }}
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                </section>

                {/* 1. Overall Leaderboard with checkboxes controlling all graphs below */}
                <section className="pa-section" aria-labelledby="pa-rankings-h">
                  <div className="pa-sec-head">
                    <div>
                      <h2 id="pa-rankings-h" className="pa-sec-title">
                        Overall rankings
                      </h2>
                      <p className="pa-sec-sub">
                        Top 5 models are preselected for the comparison graphs below. Check or uncheck any model to update all
                        charts at once.
                      </p>
                    </div>
                    <div className="pa-sel-controls">
                      <span className="pa-sel-count">{checkedRows.length} selected for charts</span>
                      <button
                        type="button"
                        className="pa-chip-btn"
                        onClick={() => setSelectedIds(rankedRows.slice(0, 5).map((r) => r.model.id))}
                      >
                        Top 5
                      </button>
                      {category !== "VLM" && (
                        <button
                          type="button"
                          className="pa-chip-btn"
                          onClick={() =>
                            setSelectedIds(
                              rankedRows
                                .filter((r) => r.model.category === "Parser")
                                .slice(0, 5)
                                .map((r) => r.model.id),
                            )
                          }
                        >
                          Top 5 parsers
                        </button>
                      )}
                      <button
                        type="button"
                        className="pa-chip-btn"
                        onClick={() => setSelectedIds(rankedRows.map((r) => r.model.id))}
                      >
                        All ({rankedRows.length})
                      </button>
                    </div>
                  </div>

                  {activePageCount === 0 ? (
                    <div className="rp-card pa-empty">
                      No pages match this Industry × Document type combination. Try resetting one of the filters above.
                    </div>
                  ) : (
                    <div className="pa-table-wrap">
                      <table className="pa-table">
                        <thead>
                          <tr>
                            <th style={{ width: 38 }} aria-label="Compare in charts">
                              Chart
                            </th>
                            <th style={{ width: 36 }}>#</th>
                            <th>Model &amp; version</th>
                            <th style={{ width: 210 }}>{isFiltered ? "Slice mean" : "Mean score (95% CI)"}</th>
                            <th className="num">$/1k</th>
                            <th className="num">Median</th>
                            <th className="num">≥ 9.5</th>
                            <th className="num">&lt; 7.0</th>
                            <th className="num">Coverage</th>
                            <th className="num">Parsed</th>
                            <th style={{ width: 88 }} />
                          </tr>
                        </thead>
                        <tbody>
                          {rankedRows.map((row, idx) => {
                            const m = row.model;
                            const checked = selectedSet.has(m.id);
                            return (
                              <tr key={m.id} className={checked ? "is-checked" : undefined}>
                                <td>
                                  <label className="pa-check-wrap" title={`Include ${m.label} in graphs below`}>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleSelect(m.id)}
                                      aria-label={`Include ${m.label} in comparison charts`}
                                    />
                                    <span
                                      className="pa-swatch"
                                      style={{ background: checked ? row.color : "transparent", borderColor: row.color }}
                                    />
                                  </label>
                                </td>
                                <td className="pa-rank">{idx + 1}</td>
                                <td>
                                  <div className="pa-model-cell">
                                    <span className="pa-model-name">
                                      {m.label}
                                      <span className={`pa-tag ${m.category === "VLM" ? "vlm" : ""}`}>{m.category}</span>
                                      {m.failed > 0 && (
                                        <span
                                          className="pa-tag fail"
                                          title={`${m.failed} pages failed to parse and were scored as empty output`}
                                        >
                                          {m.failed} failed
                                        </span>
                                      )}
                                    </span>
                                    <span className="pa-model-sub">
                                      {m.provider} · {m.version}
                                    </span>
                                  </div>
                                </td>
                                <td>
                                  <div className="pa-score-bar-wrap">
                                    <div className="pa-score-main">
                                      <span className="pa-score-num">{row.sliceMean.toFixed(2)}</span>
                                      {!isFiltered && (
                                        <span className="pa-ci">
                                          [{m.ci95[0].toFixed(2)}–{m.ci95[1].toFixed(2)}]
                                        </span>
                                      )}
                                    </div>
                                    <div className="pa-bar-track">
                                      <div
                                        className="pa-bar-fill"
                                        style={{
                                          width: `${Math.max(0, Math.min(100, row.sliceMean * 10))}%`,
                                          background: row.color,
                                        }}
                                      />
                                    </div>
                                  </div>
                                </td>
                                <td className="num">{fmtPrice(m.listPricePer1k)}</td>
                                <td className="num">{row.sliceMedian !== null ? row.sliceMedian.toFixed(1) : "–"}</td>
                                <td className="num">{fmtPct(row.slicePerfectRate)}</td>
                                <td className="num">{fmtPct(row.sliceLowRate)}</td>
                                <td className="num">
                                  {m.ok.toLocaleString("en-US")}/{m.samples.toLocaleString("en-US")}
                                </td>
                                <td className="num">{fmtDate(m.parseDate)}</td>
                                <td>
                                  <button type="button" className="pa-row-btn" onClick={() => jumpToInspectModel(m.id)}>
                                    Inspect
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="pa-request-inline">
                    Missing a parser?{" "}
                    <a href="mailto:srivibha@reducto.ai?subject=Request%20to%20add%20a%20parser%20to%20ParseJudge&body=Parser%20or%20model%20name%3A%0ADocs%20%2F%20API%20link%3A%0AAre%20you%20from%20the%20provider%20team%3F%20(yes%2Fno)%3A%0A">
                      Request to add it →
                    </a>
                  </div>
                </section>

                {/* 2. Report-style comparison graphs (Score vs. price + Score by document type) */}
                <section className="pa-section" aria-label="Comparison graphs">
                  {checkedRows.length === 0 ? (
                    <div className="rp-card pa-empty">
                      Select at least one model in the rankings table above to view comparison graphs.
                    </div>
                  ) : (
                    <div className="pa-report-charts">
                      {/* Left: Score vs. price (ParseJudge log-x scatter style) */}
                      <div className="rp-card pa-chart-card">
                        <div className="pa-card-head">
                          <div>
                            <div className="rp-chart-t">Score vs. price</div>
                            <div className="pa-card-sub">
                              Active slice mean vs. published list price per 1,000 pages (log scale)
                            </div>
                          </div>
                        </div>
                        {activePageCount === 0 ? (
                          <div className="pa-chart-empty">
                            No pages match this Industry × Document type filter. Reset one of the filters above to plot scores.
                          </div>
                        ) : pricedChecked.length === 0 ? (
                          <div className="pa-chart-empty">
                            None of the currently checked models have a fixed per-1,000-page list price (vision LLMs are billed
                            per token). Check a document parser above to plot Score vs. price.
                          </div>
                        ) : (
                          <PriceScatterChart rows={pricedChecked.filter((r) => r.sliceCount > 0)} />
                        )}
                        {unpricedChecked.length > 0 && pricedChecked.length > 0 && (
                          <div className="pa-chart-footnote">
                            Omitted (token-billed / no fixed per-page price):{" "}
                            {unpricedChecked.map((r) => shortModelLabel(r.model)).join(", ")}.
                          </div>
                        )}
                      </div>

                      {/* Right: Score by document type (real saved metric; latency not recorded offline) */}
                      <div className="rp-card pa-chart-card">
                        <div className="pa-card-head">
                          <div>
                            <div className="rp-chart-t">Score by document type</div>
                            <div className="pa-card-sub">
                              Mean 1–10 score across all 6 ParseArena categories
                              {industryFilter !== "all"
                                ? ` · ${summary.industries.find((i) => i.id === industryFilter)?.label}`
                                : ""}
                            </div>
                          </div>
                        </div>
                        <DocTypeChart series={docTypeSeries} checkedRows={checkedRows} activeSubset={subsetFilter} />
                        <div className="pa-chart-footnote">
                          Offline ParseArena runs do not record per-page latency, so document-type breakdown is shown here instead
                          of Score vs. latency.
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {/* 3. Head to head (Direct 2-provider picker + ParseJudge matrix table) */}
                <section className="pa-section rp-card pa-report-card" aria-labelledby="pa-h2h-h">
                  <div className="rp-sec-h pa-sec-h-wrap">
                    <div>
                      <h2 id="pa-h2h-h">Head to head</h2>
                      <span className="rp-count">
                        Wins · ties · losses, row against column ({activePageCount.toLocaleString("en-US")} pages ·{" "}
                        {activeSliceLabel})
                      </span>
                    </div>
                  </div>

                  {/* Direct 2-provider selector */}
                  <div className="pa-h2h-direct">
                    <div className="pa-h2h-pickers">
                      <select
                        className="pa-select"
                        aria-label="First model for head-to-head comparison"
                        value={effectiveH2hA}
                        onChange={(e) => setH2hA(e.target.value)}
                      >
                        {h2hEligibleModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <span className="pa-vs-badge">vs</span>
                      <select
                        className="pa-select"
                        aria-label="Second model for head-to-head comparison"
                        value={effectiveH2hB}
                        onChange={(e) => setH2hB(e.target.value)}
                      >
                        {h2hEligibleModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {directH2H && directH2H.total > 0 ? (
                      <div className="pa-h2h-direct-stats">
                        <span className="pa-h2h-stat win">
                          <strong>{directH2H.wins.toLocaleString("en-US")}</strong> wins (
                          {((directH2H.wins / directH2H.total) * 100).toFixed(1)}%)
                        </span>
                        <span className="pa-h2h-stat tie">
                          <strong>{directH2H.ties.toLocaleString("en-US")}</strong> ties
                        </span>
                        <span className="pa-h2h-stat loss">
                          <strong>{directH2H.losses.toLocaleString("en-US")}</strong> losses (
                          {((directH2H.losses / directH2H.total) * 100).toFixed(1)}%)
                        </span>
                        <span className="pa-h2h-stat delta">
                          Avg delta:{" "}
                          <strong>
                            {directH2H.meanDiff >= 0 ? "+" : ""}
                            {directH2H.meanDiff.toFixed(2)}
                          </strong>
                        </span>
                      </div>
                    ) : (
                      <span className="pa-card-sub">Pick two different models to compare directly.</span>
                    )}
                  </div>

                  {checkedRows.length < 2 ? (
                    <div className="pa-chart-empty">Check at least 2 models in the table above to view the matrix.</div>
                  ) : (
                    <div className="h2h-scroll pa-h2h-matrix-wrap">
                      <table className="h2h pa-h2h-table">
                        <thead>
                          <tr>
                            <th />
                            {checkedRows.map((col) => (
                              <th key={col.model.id}>vs {shortModelLabel(col.model)}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {checkedRows.map((row) => (
                            <tr key={row.model.id}>
                              <th scope="row">
                                <span className="pa-dot" style={{ background: row.color }} />
                                {shortModelLabel(row.model)}
                              </th>
                              {checkedRows.map((col) => {
                                if (row.model.id === col.model.id) {
                                  return (
                                    <td key={col.model.id} className="pa-h2h-diag">
                                      —
                                    </td>
                                  );
                                }
                                const cell = h2hMatrix.get(`${row.model.id}::${col.model.id}`);
                                if (!cell || cell.total === 0) return <td key={col.model.id}>–</td>;
                                const activePair = h2hA === row.model.id && h2hB === col.model.id;
                                return (
                                  <td key={col.model.id} className={`pa-h2h-cell${activePair ? " is-active" : ""}`}>
                                    <button
                                      type="button"
                                      className="pa-h2h-btn"
                                      onClick={() => {
                                        setH2hA(row.model.id);
                                        setH2hB(col.model.id);
                                      }}
                                      title={`Compare ${row.model.label} vs ${col.model.label}`}
                                    >
                                      <span className="pa-wtl-w">{cell.wins}</span>
                                      <span className="pa-wtl-sep">·</span>
                                      <span className="pa-wtl-t">{cell.ties}</span>
                                      <span className="pa-wtl-sep">·</span>
                                      <span className="pa-wtl-l">{cell.losses}</span>
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* 4. Where providers disagree (clearer explanation + gap filters + click to inspect) */}
                <section className="pa-section rp-card dg-card pa-report-card" aria-labelledby="pa-dg-h">
                  <div className="rp-sec-h pa-dg-head">
                    <div>
                      <h2 id="pa-dg-h">Where providers disagree</h2>
                      <p className="pa-dg-explain">
                        Each vertical range shows the spread between the highest and lowest checked provider on one page (1–10
                        blind score), ordered from widest gap to narrowest. Larger gaps mean parsers disagreed most on that page.
                      </p>
                    </div>
                    <div className="pa-dg-controls">
                      <div className="pa-seg" role="tablist" aria-label="Minimum score gap">
                        {(
                          [
                            [0, "All"],
                            [2, "2+"],
                            [3, "3+"],
                            [5, "5+"],
                          ] as const
                        ).map(([g, label]) => (
                          <button
                            key={g}
                            type="button"
                            role="tab"
                            aria-selected={gapThreshold === g}
                            className={`pa-seg-btn${gapThreshold === g ? " is-active" : ""}`}
                            onClick={() => setGapThreshold(g)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <div className="pa-seg" role="tablist" aria-label="Disagreement view">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={disagreeView === "pages"}
                          className={`pa-seg-btn${disagreeView === "pages" ? " is-active" : ""}`}
                          onClick={() => setDisagreeView("pages")}
                        >
                          Widest-gap pages
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={disagreeView === "categories"}
                          className={`pa-seg-btn${disagreeView === "categories" ? " is-active" : ""}`}
                          onClick={() => setDisagreeView("categories")}
                        >
                          By document type
                        </button>
                      </div>
                    </div>
                  </div>

                  {checkedRows.length < 2 ? (
                    <div className="pa-chart-empty">Check at least 2 models above to see where providers disagree.</div>
                  ) : disagreeData.all.length === 0 ? (
                    <div className="pa-chart-empty">No pages match this Industry × Document type filter.</div>
                  ) : disagreeView === "categories" ? (
                    <div className="pa-dg-cat-grid">
                      {disagreeData.bySubset.map((c) => (
                        <div key={c.label} className="pa-dg-cat-card">
                          <div className="pa-dg-cat-top">
                            <strong>{c.label}</strong>
                            <span className="pa-card-sub">{c.count} pages</span>
                          </div>
                          <div className="pa-dg-cat-metrics">
                            <div>
                              <span className="pa-dg-big">{c.meanGap.toFixed(2)}</span>
                              <span className="pa-dg-lbl">avg score gap (pts)</span>
                            </div>
                            <div>
                              <span className="pa-dg-big">{(c.wideShare * 100).toFixed(0)}%</span>
                              <span className="pa-dg-lbl">pages with {gapThreshold > 0 ? gapThreshold : 2}+ pt gap</span>
                            </div>
                          </div>
                          <div className="pa-bar-track">
                            <div
                              className="pa-bar-fill"
                              style={{ width: `${Math.min(100, c.meanGap * 16)}%`, background: "#6b3fa0" }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : disagreeData.filtered.length === 0 ? (
                    <div className="pa-chart-empty">
                      No pages in this filter have a score gap of {gapThreshold}+ points among the checked providers.
                    </div>
                  ) : (
                    <>
                      <div className="pa-dg-summary-strip">
                        <span>
                          <strong>{disagreeData.filtered.length.toLocaleString("en-US")}</strong> of{" "}
                          {activePageCount.toLocaleString("en-US")} pages{" "}
                          {gapThreshold > 0 ? `have a ${gapThreshold}+ pt score gap` : "ranked by score gap"}
                        </span>
                        <span className="pa-card-sub">
                          Showing top {Math.min(48, disagreeData.filtered.length)} widest-gap pages · Hover any column for exact
                          scores
                        </span>
                      </div>

                      <DisagreeRangeChart
                        items={disagreeData.filtered.slice(0, 48)}
                        hovered={hoveredPage}
                        onHover={setHoveredPage}
                        onSelectInspectable={(item) => {
                          if (item.inspectableId) jumpToInspectPage(item.inspectableId, item.bestId, item.worstId);
                        }}
                      />

                      <div className="pa-dg-legend">
                        {checkedRows.map((row) => (
                          <span key={row.model.id} className="pa-dg-leg-item">
                            <span className="pa-dot" style={{ background: row.color }} />
                            {shortModelLabel(row.model)}
                          </span>
                        ))}
                      </div>

                      {topInspectableDisagreements.length > 0 && (
                        <div className="pa-dg-jump-box">
                          <div className="pa-dg-jump-title">
                            Jump to inspectable pages where checked providers disagreed most:
                          </div>
                          <div className="pa-dg-jump-list">
                            {topInspectableDisagreements.map((item) => (
                              <button
                                key={item.inspectableId}
                                type="button"
                                className="pa-dg-jump-chip"
                                onClick={() =>
                                  item.inspectableId && jumpToInspectPage(item.inspectableId, item.bestId, item.worstId)
                                }
                              >
                                <span className="mono">{item.inspectableId}</span>
                                <span className="pa-dg-jump-meta">
                                  {item.subsetLabel} · {item.min.toFixed(1)}–{item.max.toFixed(1)} (gap {item.gap.toFixed(1)})
                                </span>
                                <span className="pa-dg-jump-go">Inspect ↓</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>

                {/* 5. Document-output inspection (placed below overview charts; clearly distinguished from 2,000-page ranking) */}
                {samples.length > 0 && (
                  <section className="pa-section" aria-labelledby="pa-inspect-h" ref={inspectorRef} tabIndex={-1}>
                    <div className="pa-sec-head">
                      <div>
                        <h2 id="pa-inspect-h" className="pa-sec-title">
                          Inspect document outputs side by side
                        </h2>
                        <p className="pa-sec-sub">
                          Representative sample pages from ParseArena v3—separate from the full 2,000-page dataset used for the
                          rankings and charts above.
                        </p>
                      </div>
                      <span className="pa-sample-callout">
                        {samples.length} inspectable sample pages · Rankings above use all{" "}
                        {summary.samples.toLocaleString("en-US")} pages
                      </span>
                    </div>

                    <div className="pa-inspector-bar">
                      <div className="pa-tabs" role="tablist" aria-label="Sample document type">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={inspectSubset === "all"}
                          className={`pa-tab${inspectSubset === "all" ? " is-active" : ""}`}
                          onClick={() => {
                            setInspectSubset("all");
                            if (samples[0]) setSampleId(samples[0].id);
                          }}
                        >
                          All <span className="cnt">{samples.length}</span>
                        </button>
                        {summary.subsets.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            role="tab"
                            aria-selected={inspectSubset === s.id}
                            className={`pa-tab${inspectSubset === s.id ? " is-active" : ""}`}
                            onClick={() => {
                              setInspectSubset(s.id);
                              const first = samples.find((x) => x.subset === s.id);
                              if (first) setSampleId(first.id);
                            }}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>

                      <select
                        className="pa-select"
                        aria-label="Select inspectable sample page"
                        value={currentSample?.id ?? ""}
                        onChange={(e) => setSampleId(e.target.value)}
                      >
                        {filteredSamples.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.id} · {s.subsetLabel} · {s.industryLabel}
                          </option>
                        ))}
                      </select>
                    </div>

                    {currentSample && (
                      <>
                        <div className="pa-sample-scores">
                          {summary.models.map((m) => {
                            const sc = currentSample.scores[m.id];
                            const isA = modelA === m.id;
                            const isB = modelB === m.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                className={`pa-score-chip${isA ? " is-a" : ""}${isB ? " is-b" : ""}`}
                                onClick={(e) => {
                                  if (e.shiftKey) setModelB(m.id);
                                  else setModelA(m.id);
                                }}
                                title="Click to load into Parser A (Shift+click for Parser B)"
                              >
                                <span>{m.label}</span>
                                <span className="sc">{typeof sc === "number" ? sc.toFixed(1) : "–"}</span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="pa-panes pa-inspector-grid">
                          <div className="pa-pane">
                            <div className="pa-pane-head">
                              <strong>{currentSample.id}</strong>
                              <span className="pa-pane-meta">
                                {currentSample.subsetLabel} · {currentSample.industryLabel}
                              </span>
                            </div>
                            <div className="pa-pane-body pa-img-wrap">
                              <img src={currentSample.image} alt={`Original page ${currentSample.id}`} loading="lazy" />
                            </div>
                            <div className="pa-img-meta">
                              Languages: {(currentSample.languages ?? []).join(", ") || "en"}
                              {currentSample.visualCondition ? ` · Condition: ${currentSample.visualCondition}` : ""}
                              {currentSample.difficulty !== null && ` · Difficulty: ${currentSample.difficulty}/10`}
                              {currentSample.sourceUrl && (
                                <>
                                  <br />
                                  <a href={currentSample.sourceUrl} target="_blank" rel="noopener">
                                    Source document
                                  </a>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="pa-pane">
                            <div className="pa-pane-head">
                              <select
                                className="pa-select"
                                aria-label="Parser A"
                                value={modelA}
                                onChange={(e) => setModelA(e.target.value)}
                              >
                                {summary.models.map((m) => {
                                  const sc = currentSample.scores[m.id];
                                  const s = typeof sc === "number" ? ` (${sc.toFixed(1)})` : "";
                                  return (
                                    <option key={m.id} value={m.id}>
                                      {m.label}
                                      {s}
                                    </option>
                                  );
                                })}
                              </select>
                              <div className="pa-pane-tools">
                                <span className={`pa-badge-score ${scoreTone(scoreA)}`} title={`Repeats: ${repeatsA.join(", ")}`}>
                                  {typeof scoreA === "number" ? `${scoreA.toFixed(1)}/10` : "Failed"}
                                </span>
                                <button
                                  type="button"
                                  className="pa-raw-toggle"
                                  onClick={() => setRawA((v) => !v)}
                                  aria-pressed={rawA}
                                >
                                  {rawA ? "Rendered" : "Raw"}
                                </button>
                              </div>
                            </div>
                            <div className="pa-pane-body">
                              {!outA?.ok ? (
                                <div className="pa-error">Parse failed ({outA?.error ?? "empty output"})</div>
                              ) : rawA ? (
                                <pre className="pa-raw">{outA.markdown}</pre>
                              ) : (
                                <RenderedMarkdown md={outA.markdown} />
                              )}
                              {outA?.truncated && (
                                <p className="pa-img-meta">Output truncated at 24,000 characters for preview.</p>
                              )}
                            </div>
                          </div>

                          <div className="pa-pane">
                            <div className="pa-pane-head">
                              <select
                                className="pa-select"
                                aria-label="Parser B"
                                value={modelB}
                                onChange={(e) => setModelB(e.target.value)}
                              >
                                {summary.models.map((m) => {
                                  const sc = currentSample.scores[m.id];
                                  const s = typeof sc === "number" ? ` (${sc.toFixed(1)})` : "";
                                  return (
                                    <option key={m.id} value={m.id}>
                                      {m.label}
                                      {s}
                                    </option>
                                  );
                                })}
                              </select>
                              <div className="pa-pane-tools">
                                <span className={`pa-badge-score ${scoreTone(scoreB)}`} title={`Repeats: ${repeatsB.join(", ")}`}>
                                  {typeof scoreB === "number" ? `${scoreB.toFixed(1)}/10` : "Failed"}
                                </span>
                                <button
                                  type="button"
                                  className="pa-raw-toggle"
                                  onClick={() => setRawB((v) => !v)}
                                  aria-pressed={rawB}
                                >
                                  {rawB ? "Rendered" : "Raw"}
                                </button>
                              </div>
                            </div>
                            <div className="pa-pane-body">
                              {!outB?.ok ? (
                                <div className="pa-error">Parse failed ({outB?.error ?? "empty output"})</div>
                              ) : rawB ? (
                                <pre className="pa-raw">{outB.markdown}</pre>
                              ) : (
                                <RenderedMarkdown md={outB.markdown} />
                              )}
                              {outB?.truncated && (
                                <p className="pa-img-meta">Output truncated at 24,000 characters for preview.</p>
                              )}
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </section>
                )}

                {/* Bottom CTA + Run provenance facts (matching Report.tsx rp-about) */}
                <section className="pa-section rp-card">
                  <div className="rp-about">
                    {[
                      ["Dataset", `${summary.dataset} · 2,000 pages`],
                      ["Judge", `${summary.judge.model} · ${summary.judge.reasoningEffort} · ${summary.judge.repeats}×`],
                      ["Blinding", "Shuffled, provider names hidden"],
                      ["Evaluation", summary.evaluation],
                    ].map(([l, v]) => (
                      <div key={l} className="rp-fact">
                        <div className="l">{l}</div>
                        <div className="v">{v}</div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="pa-footer-cta">
                  <div>
                    <strong>Ready to compare on your own documents?</strong>
                    <p>
                      Rankings vary by document mix. Upload your own PDFs, DOCX, or PPTX and run the open-source judge with your
                      own API keys.
                    </p>
                  </div>
                  <Go to="/" className="pa-cta">
                    Run on your own documents →
                  </Go>
                </section>
              </>
            )}
          </>
        )}
        <SiteFoot />
      </main>
    </Shell>
  );
};

/* ---------- Report-style SVG charts (matching ParseJudge's Report.tsx look & feel) ---------- */

const PriceScatterChart = ({ rows }: { readonly rows: ReadonlyArray<ComputedModelRow> }) => {
  const W = 500;
  const H = 232;
  const m = { l: 42, r: 22, t: 14, b: 40 };
  const prices = rows.map((r) => r.model.listPricePer1k ?? 1);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const lx0 = Math.log(Math.max(0.5, minP)) - 0.28;
  const lx1 = Math.log(Math.max(minP * 2, maxP)) + 0.28;
  const minScore = Math.max(1, Math.floor(Math.min(...rows.map((r) => r.sliceMean))) - 1);

  const sx = (p: number) => m.l + ((Math.log(p) - lx0) / (lx1 - lx0 || 1)) * (W - m.l - m.r);
  const sy = (s: number) => m.t + ((10 - s) / (10 - minScore)) * (H - m.t - m.b);
  const xTicks = [1, 2, 5, 10, 15, 20].filter((t) => Math.log(t) >= lx0 && Math.log(t) <= lx1);
  const yTicks: number[] = [];
  for (let v = minScore; v <= 10; v++) yTicks.push(v);

  const midX = (m.l + W - m.r) / 2;
  const midY = (m.t + H - m.b) / 2;

  return (
    <svg className="pa-svg-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Score versus price scatter plot">
      <rect className="pa-zone" x={m.l} y={m.t} width={midX - m.l} height={midY - m.t} rx={4} />
      <text className="pa-zone-l" x={m.l + 8} y={m.t + 16}>
        Ideal
      </text>
      {yTicks.map((v) => (
        <g key={v}>
          <line className={v === minScore ? "pa-ax-base" : "pa-ax-grid"} x1={m.l} x2={W - m.r} y1={sy(v)} y2={sy(v)} />
          <text className="pa-ax-txt" x={m.l - 8} y={sy(v) + 4} textAnchor="end">
            {v}
          </text>
        </g>
      ))}
      {xTicks.map((t) => (
        <g key={t}>
          <line className="pa-ax-grid" x1={sx(t)} x2={sx(t)} y1={m.t} y2={H - m.b} />
          <text className="pa-ax-txt" x={sx(t)} y={H - m.b + 16} textAnchor="middle">
            ${t}
          </text>
        </g>
      ))}
      <text className="pa-ax-title" x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle">
        Price per 1k pages (log)
      </text>
      <text
        className="pa-ax-title"
        x={12}
        y={(m.t + H - m.b) / 2}
        textAnchor="middle"
        transform={`rotate(-90 12 ${(m.t + H - m.b) / 2})`}
      >
        Mean score
      </text>
      {rows.map((r, i) => {
        const cx = sx(r.model.listPricePer1k ?? 1);
        const cy = sy(r.sliceMean);
        const rightSide = cx > W - m.r - 120;
        // Slight vertical stagger for providers at identical $10 price
        const dy = i % 2 === 0 ? -4 : 11;
        return (
          <g key={r.model.id}>
            <circle cx={cx} cy={cy} r={5} fill={r.color} stroke="#fff" strokeWidth={1.5}>
              <title>
                {r.model.label}: {r.sliceMean.toFixed(2)} ({fmtPrice(r.model.listPricePer1k)} / 1k pages)
              </title>
            </circle>
            <text className="pa-pt-lbl" x={rightSide ? cx - 8 : cx + 8} y={cy + dy} textAnchor={rightSide ? "end" : "start"}>
              {shortModelLabel(r.model)} {r.sliceMean.toFixed(1)}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

const DocTypeChart = ({
  series,
  checkedRows,
  activeSubset,
}: {
  readonly series: ReadonlyArray<{
    readonly subset: SubsetInfo;
    readonly count: number;
    readonly means: ReadonlyArray<{
      readonly modelId: string;
      readonly label: string;
      readonly color: string;
      readonly mean: number | null;
    }>;
  }>;
  readonly checkedRows: ReadonlyArray<ComputedModelRow>;
  readonly activeSubset: string;
}) => {
  const W = 500;
  const H = 232;
  const m = { l: 42, r: 16, t: 14, b: 40 };
  const allVals = series.flatMap((s) => s.means.map((x) => x.mean).filter((v): v is number => v !== null));
  const minScore = allVals.length > 0 ? Math.max(1, Math.floor(Math.min(...allVals)) - 1) : 5;
  const stepX = series.length > 1 ? (W - m.l - m.r) / (series.length - 1) : 0;
  const sx = (i: number) => m.l + i * stepX;
  const sy = (s: number) => m.t + ((10 - s) / (10 - minScore)) * (H - m.t - m.b);
  const yTicks: number[] = [];
  for (let v = minScore; v <= 10; v++) yTicks.push(v);

  return (
    <>
      <svg className="pa-svg-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Mean score by document type">
        {yTicks.map((v) => (
          <g key={v}>
            <line className={v === minScore ? "pa-ax-base" : "pa-ax-grid"} x1={m.l} x2={W - m.r} y1={sy(v)} y2={sy(v)} />
            <text className="pa-ax-txt" x={m.l - 8} y={sy(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {series.map((s, i) => (
          <g key={s.subset.id}>
            {activeSubset === s.subset.id && (
              <rect className="pa-zone" x={sx(i) - 24} y={m.t} width={48} height={H - m.t - m.b} rx={4} />
            )}
            <text className="pa-ax-txt" x={sx(i)} y={H - m.b + 16} textAnchor="middle">
              {shortSubsetLabel(s.subset)}
            </text>
          </g>
        ))}
        <text className="pa-ax-title" x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle">
          Document type
        </text>
        <text
          className="pa-ax-title"
          x={12}
          y={(m.t + H - m.b) / 2}
          textAnchor="middle"
          transform={`rotate(-90 12 ${(m.t + H - m.b) / 2})`}
        >
          Mean score
        </text>
        {checkedRows.map((row) => {
          const pts = series
            .map((s, i) => {
              const found = s.means.find((x) => x.modelId === row.model.id);
              return found?.mean !== null && found?.mean !== undefined
                ? { x: sx(i), y: sy(found.mean), v: found.mean, sub: s.subset.label }
                : null;
            })
            .filter((p): p is { x: number; y: number; v: number; sub: string } => p !== null);
          if (pts.length === 0) return null;
          const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
          return (
            <g key={row.model.id}>
              <path d={d} fill="none" stroke={row.color} strokeWidth={2} strokeLinejoin="round" opacity={0.9} />
              {pts.map((p) => (
                <circle key={p.sub} cx={p.x} cy={p.y} r={3.5} fill={row.color} stroke="#fff" strokeWidth={1}>
                  <title>
                    {row.model.label} · {p.sub}: {p.v.toFixed(2)}
                  </title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="pa-mini-legend">
        {checkedRows.map((row) => (
          <span key={row.model.id} className="pa-dg-leg-item">
            <span className="pa-dot" style={{ background: row.color }} />
            {shortModelLabel(row.model)}
          </span>
        ))}
      </div>
    </>
  );
};

const DisagreeRangeChart = ({
  items,
  hovered,
  onHover,
  onSelectInspectable,
}: {
  readonly items: ReadonlyArray<DisagreePageItem>;
  readonly hovered: DisagreePageItem | null;
  readonly onHover: (item: DisagreePageItem | null) => void;
  readonly onSelectInspectable: (item: DisagreePageItem) => void;
}) => {
  const W = 980;
  const H = 220;
  const m = { l: 38, r: 16, t: 16, b: 28 };
  const sy = (v: number) => m.t + ((10 - v) / 10) * (H - m.t - m.b);
  const stepX = items.length > 1 ? (W - m.l - m.r) / (items.length - 1) : 0;
  const sx = (i: number) => (items.length === 1 ? (m.l + W - m.r) / 2 : m.l + i * stepX);
  const yTicks = [0, 2, 4, 6, 8, 10];

  return (
    <div className="pa-dg-chart-box">
      <svg
        className="pa-svg-chart pa-dg-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Where checked providers disagree across pages"
        onMouseLeave={() => onHover(null)}
      >
        {yTicks.map((v) => (
          <g key={v}>
            <line className={v === 0 ? "pa-ax-base" : "pa-ax-grid"} x1={m.l} x2={W - m.r} y1={sy(v)} y2={sy(v)} />
            <text className="pa-ax-txt" x={m.l - 8} y={sy(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        <text className="pa-ax-title" x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle">
          Pages ordered by score gap (widest disagreement on the left)
        </text>
        {items.map((item, i) => {
          const cx = sx(i);
          const isHov = hovered?.pageIdx === item.pageIdx;
          const isInspectable = item.inspectableId !== null;
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: SVG chart column supports hover preview and click-to-inspect.
            <g
              key={item.pageIdx}
              className={isInspectable ? "pa-dg-col is-clickable" : "pa-dg-col"}
              tabIndex={isInspectable ? 0 : undefined}
              role={isInspectable ? "button" : undefined}
              aria-label={isInspectable ? `Inspect ${item.inspectableId} (${item.gap.toFixed(1)} pt score gap)` : undefined}
              onMouseEnter={() => onHover(item)}
              onFocus={() => onHover(item)}
              onClick={() => isInspectable && onSelectInspectable(item)}
              onKeyDown={(e) => {
                if (isInspectable && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onSelectInspectable(item);
                }
              }}
            >
              <rect x={cx - 8} y={m.t} width={16} height={H - m.t - m.b} fill={isHov ? "rgba(107,63,160,0.08)" : "transparent"} />
              <line
                x1={cx}
                x2={cx}
                y1={sy(item.max)}
                y2={sy(item.min)}
                stroke={isInspectable ? "#6b3fa0" : "#94a3b8"}
                strokeWidth={isHov || isInspectable ? 2.5 : 1.5}
                opacity={isHov ? 1 : 0.7}
              />
              {item.scores.map((s) => (
                <circle
                  key={s.modelId}
                  cx={cx}
                  cy={sy(s.score)}
                  r={isHov ? 4.2 : 3}
                  fill={s.color}
                  stroke="#fff"
                  strokeWidth={0.8}
                />
              ))}
              {isInspectable && (
                <circle cx={cx} cy={H - m.b + 9} r={3.5} fill="#6b3fa0">
                  <title>Inspectable sample {item.inspectableId} — click to inspect outputs below</title>
                </circle>
              )}
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="pa-dg-hover-strip" role="status">
          <strong>{hovered.inspectableId ? `${hovered.inspectableId} (inspectable)` : `Page #${hovered.pageIdx + 1}`}</strong>
          <span>
            {hovered.subsetLabel} · {hovered.industryLabel} · Gap: <strong>{hovered.gap.toFixed(1)} pts</strong>
          </span>
          <span className="pa-dg-hover-scores">
            {hovered.scores.map((s) => (
              <span key={s.modelId} className="pa-dg-leg-item">
                <span className="pa-dot" style={{ background: s.color }} />
                {s.label}: {s.score.toFixed(1)}
              </span>
            ))}
          </span>
        </div>
      )}
    </div>
  );
};
