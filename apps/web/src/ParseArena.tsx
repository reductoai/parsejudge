import DOMPurify from "dompurify";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { currentUser } from "./api.ts";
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

interface HeadToHeadRow {
  readonly modelId: string;
  readonly opponentId: string;
  readonly wins: number;
  readonly ties: number;
  readonly losses: number;
}

interface SubsetInfo {
  readonly id: string;
  readonly label: string;
  readonly note: string;
  readonly count: number;
}

interface IndustryInfo {
  readonly id: string;
  readonly label: string;
  readonly count: number;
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

interface SampleOutput {
  readonly ok: boolean;
  readonly markdown: string;
  readonly chars: number;
  readonly error: string | null;
}

interface SamplePage {
  readonly id: string;
  readonly subset: string;
  readonly subsetLabel: string;
  readonly industry: string;
  readonly industryLabel: string;
  readonly difficulty: number | null;
  readonly languages: ReadonlyArray<string>;
  readonly visualCondition: string;
  readonly sourcePool: string;
  readonly sourceUrl: string | null;
  readonly image: string;
  readonly scores: Readonly<Record<string, number>>;
  readonly repeats: Readonly<Record<string, ReadonlyArray<number>>>;
  readonly outputs: Readonly<Record<string, SampleOutput>>;
}

const cellBreaks = (html: string) =>
  html.replace(
    /(<t[dh]\b[^>]*>)([\s\S]*?)(?=<\/t[dh]>|<t[dhr]\b)/g,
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

const scoreTone = (x: number) => (x >= 8.5 ? "hi" : x < 6.5 ? "lo" : "mid");
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const fmtDate = (d: string | null) => (d && d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : (d ?? "—"));

export const ParseArena = () => {
  usePage("parsearena");
  const user = currentUser();

  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [samples, setSamples] = useState<ReadonlyArray<SamplePage> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<"all" | "Parser" | "VLM">("all");
  const [sliceMode, setSliceMode] = useState<"overall" | "subset" | "industry">("overall");
  const [activeSlice, setActiveSlice] = useState<string>("overall");
  const [h2hAnchor, setH2hAnchor] = useState<string>("");

  const [sampleSubset, setSampleSubset] = useState<string>("all");
  const [sampleId, setSampleId] = useState<string>("");
  const [modelA, setModelA] = useState<string>("");
  const [modelB, setModelB] = useState<string>("");
  const [rawA, setRawA] = useState(false);
  const [rawB, setRawB] = useState(false);

  const inspectorRef = useRef<HTMLElement>(null);

  useEffect(() => {
    fetch("/parsearena-data/summary.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<SummaryData>;
      })
      .then((data) => {
        setSummary(data);
        const reducto = data.models.find((m) => m.provider === "Reducto")?.id ?? data.models[0]?.id ?? "";
        const second = data.models.find((m) => m.id !== reducto && m.category === "Parser")?.id ?? data.models[1]?.id ?? "";
        setH2hAnchor(reducto);
        setModelA(reducto);
        setModelB(second);
      })
      .catch((e) => setLoadError(String(e)));

    fetch("/parsearena-data/samples.json")
      .then((r) => (r.ok ? (r.json() as Promise<ReadonlyArray<SamplePage>>) : []))
      .then((rows) => {
        setSamples(rows);
        if (rows[0]) setSampleId(rows[0].id);
      })
      .catch(() => setSamples([]));
  }, []);

  const modelById = useMemo(() => new Map((summary?.models ?? []).map((m) => [m.id, m] as const)), [summary]);

  const rankedModels = useMemo(() => {
    if (!summary) return [];
    const filtered = summary.models.filter((m) => categoryFilter === "all" || m.category === categoryFilter);
    const scoreOf = (m: ModelSummary) => {
      if (sliceMode === "subset" && activeSlice !== "overall") return m.bySubset[activeSlice] ?? m.mean;
      if (sliceMode === "industry" && activeSlice !== "overall") return m.byIndustry[activeSlice] ?? m.mean;
      return m.mean;
    };
    return [...filtered].sort((a, b) => scoreOf(b) - scoreOf(a));
  }, [summary, categoryFilter, sliceMode, activeSlice]);

  const h2hRows = useMemo(() => {
    if (!summary || !h2hAnchor) return [];
    return summary.headToHead
      .filter((r) => r.modelId === h2hAnchor)
      .sort((a, b) => {
        const ra = (a.wins + 0.5 * a.ties) / Math.max(1, a.wins + a.ties + a.losses);
        const rb = (b.wins + 0.5 * b.ties) / Math.max(1, b.wins + b.ties + b.losses);
        return rb - ra;
      });
  }, [summary, h2hAnchor]);

  const filteredSamples = useMemo(() => {
    if (!samples) return [];
    return sampleSubset === "all" ? samples : samples.filter((s) => s.subset === sampleSubset);
  }, [samples, sampleSubset]);

  const currentSample = useMemo(
    () => filteredSamples.find((s) => s.id === sampleId) ?? filteredSamples[0] ?? null,
    [filteredSamples, sampleId],
  );

  const activeScore = (m: ModelSummary) => {
    if (sliceMode === "subset" && activeSlice !== "overall") return m.bySubset[activeSlice] ?? m.mean;
    if (sliceMode === "industry" && activeSlice !== "overall") return m.byIndustry[activeSlice] ?? m.mean;
    return m.mean;
  };

  const incompleteModels = useMemo(() => (summary?.models ?? []).filter((m) => m.ok < m.samples), [summary]);

  const inspectModel = (id: string) => {
    if (id === modelB) {
      setModelB(modelA);
      setModelA(id);
    } else {
      setModelA(id);
    }
    inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <Shell topbar={<SiteBar user={user} active="examples" />} label="ParseArena example">
      <div className="pa-page">
        <header className="pa-head">
          <div>
            <div className="pa-eyebrow">Example dataset · ParseArena v3</div>
            <h1 className="pa-title">ParseArena v3: 2,000-page example comparison</h1>
            <p className="pa-lede">
              Explore an ongoing comparison of {summary ? summary.models.length : 14} document parsers and vision LLMs on the same
              2,000-page public example dataset across 6 document types and 7 industries. Because parser rankings vary by document
              mix, inspect the rankings and real side-by-side outputs below, then test your own documents.
            </p>
            {summary && (
              <div className="pa-meta-strip">
                <span className="pa-pill">Dataset: ParseArena v3 ({summary.dataset})</span>
                <span className="pa-pill">Evaluated: {summary.finishedAt.slice(0, 10)}</span>
                <span className="pa-pill">
                  Judge: {summary.judge.model} ({summary.judge.reasoningEffort}, {summary.judge.repeats}×)
                </span>
                <span className="pa-pill">Ongoing reference dataset</span>
              </div>
            )}
          </div>
          <div className="pa-head-actions">
            <Go className="pa-cta" to="/">
              Test your own documents →
            </Go>
            <Go className="pa-cta pa-cta-secondary" to="/methodology">
              Read scoring methodology
            </Go>
          </div>
        </header>

        {summary && (
          <section className="pa-overview" aria-label="About this dataset and scoring">
            <div className="pa-overview-item">
              <strong>What was tested</strong>
              <p>
                {summary.samples.toLocaleString("en-US")} single-page public PDFs (1,242 source documents) spanning tables (810),
                simple pages (400), charts (290), handwriting (215), equations/code (175), and noisy scans (110) across 7
                industries. Pre-scored offline so all 2,000 pages are included beyond the 1,000-page upload limit; no private
                customer files.
              </p>
            </div>
            <div className="pa-overview-item">
              <strong>How scoring works</strong>
              <p>
                Every page is judged blind 1–10 against its 200-DPI image by {summary.judge.model} (
                {summary.judge.reasoningEffort} reasoning, {summary.judge.repeats} repeats; mean + 95% bootstrap CI). Failed
                parses are scored as empty output and flagged below. Kept separate from live ParseJudge runs (
                <code>compare-v4</code>, <code>gpt-6.1-sol</code>, 1×) so different judge models are never mixed.
              </p>
            </div>
          </section>
        )}

        {loadError && <p style={{ color: "var(--bad)", marginTop: 24 }}>Failed to load ParseArena data: {loadError}</p>}
        {!summary && !loadError && <p style={{ color: "var(--muted)", marginTop: 24 }}>Loading 2,000-page comparison…</p>}

        {summary && (
          <>
            <section className="pa-section">
              <div className="pa-sec-head">
                <h2 className="pa-sec-title">Rankings & scores ({summary.samples.toLocaleString("en-US")} pages)</h2>
                <span className="pa-sec-note">
                  Mean 1–10 comparative score across {summary.judge.repeats} blind repeats · 95% bootstrap CI
                </span>
              </div>

              <div className="pa-controls">
                <fieldset className="pa-seg" aria-label="Filter by model type">
                  {(["all", "Parser", "VLM"] as const).map((cat) => (
                    <button key={cat} type="button" aria-pressed={categoryFilter === cat} onClick={() => setCategoryFilter(cat)}>
                      {cat === "all" ? "All models" : cat === "Parser" ? "Document parsers" : "Vision LLMs"}
                    </button>
                  ))}
                </fieldset>

                <fieldset className="pa-seg" aria-label="Slice by document type">
                  <button
                    type="button"
                    aria-pressed={sliceMode === "overall"}
                    onClick={() => {
                      setSliceMode("overall");
                      setActiveSlice("overall");
                    }}
                  >
                    Overall <span>{summary.samples}</span>
                  </button>
                  {summary.subsets.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      aria-pressed={sliceMode === "subset" && activeSlice === sub.id}
                      onClick={() => {
                        setSliceMode("subset");
                        setActiveSlice(sub.id);
                      }}
                    >
                      {sub.label} <span>{sub.count}</span>
                    </button>
                  ))}
                </fieldset>
              </div>

              <div className="pa-controls" style={{ marginTop: -6 }}>
                <fieldset className="pa-seg" aria-label="Slice by industry">
                  {summary.industries.map((ind) => (
                    <button
                      key={ind.id}
                      type="button"
                      aria-pressed={sliceMode === "industry" && activeSlice === ind.id}
                      onClick={() => {
                        setSliceMode("industry");
                        setActiveSlice(ind.id);
                      }}
                    >
                      {ind.label} <span>{ind.count}</span>
                    </button>
                  ))}
                </fieldset>
              </div>

              <div className="pa-table-wrap">
                <table className="pa-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Model & version</th>
                      <th>{sliceMode === "overall" ? "Mean score (95% CI)" : "Slice mean"}</th>
                      <th>Median</th>
                      <th>≥ 9.5</th>
                      <th>&lt; 7.0</th>
                      <th>Coverage</th>
                      <th>Parsed</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rankedModels.map((m, idx) => {
                      const sc = activeScore(m);
                      return (
                        <tr key={m.id}>
                          <td className="pa-rank">{idx + 1}</td>
                          <td>
                            <div className="pa-model-cell">
                              <span className="pa-model-name">
                                {m.label}
                                <span className={`pa-badge${m.category === "VLM" ? " vlm" : ""}`}>{m.category}</span>
                                {m.ok < m.samples && <span className="pa-badge warn">{m.samples - m.ok} failed</span>}
                              </span>
                              <span className="pa-model-sub">
                                {m.provider} · {m.version}
                              </span>
                            </div>
                          </td>
                          <td className="pa-score-bar-cell">
                            <div className="pa-score-row">
                              <span className="pa-score-num">{sc.toFixed(2)}</span>
                              {sliceMode === "overall" && (
                                <span className="pa-ci">
                                  [{m.ci95[0].toFixed(2)}, {m.ci95[1].toFixed(2)}]
                                </span>
                              )}
                            </div>
                            <div className="pa-bar-track">
                              <div className="pa-bar-fill" style={{ width: `${Math.max(0, Math.min(100, sc * 10))}%` }} />
                            </div>
                          </td>
                          <td className="pa-num">{m.median !== null ? m.median.toFixed(1) : "—"}</td>
                          <td className="pa-num">{pct(m.perfectRate)}</td>
                          <td className="pa-num">{pct(m.lowRate)}</td>
                          <td className="pa-num">
                            {m.ok.toLocaleString("en-US")}/{m.samples.toLocaleString("en-US")}
                          </td>
                          <td className="pa-num">{fmtDate(m.parseDate)}</td>
                          <td>
                            <button className="pa-inspect-btn" type="button" onClick={() => inspectModel(m.id)}>
                              Inspect outputs
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {incompleteModels.length > 0 && (
                <p className="pa-sec-note" style={{ marginTop: 10 }}>
                  Incomplete parses (scored as empty output on failed pages per protocol):{" "}
                  {incompleteModels.map((m) => `${m.label} (${m.ok}/${m.samples})`).join(" · ")}.
                </p>
              )}
            </section>

            <section className="pa-section">
              <div className="pa-sec-head">
                <h2 className="pa-sec-title">Head-to-head score (wins + ½ ties)</h2>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <label htmlFor="pa-h2h-select" className="pa-sec-note">
                    Anchor model:
                  </label>
                  <select
                    id="pa-h2h-select"
                    className="pa-select"
                    value={h2hAnchor}
                    onChange={(e) => setH2hAnchor(e.target.value)}
                  >
                    {summary.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.mean.toFixed(2)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="pa-h2h-grid">
                {h2hRows.map((row) => {
                  const total = Math.max(1, row.wins + row.ties + row.losses);
                  const winPct = (row.wins / total) * 100;
                  const tiePct = (row.ties / total) * 100;
                  const lossPct = (row.losses / total) * 100;
                  const scorePct = ((row.wins + 0.5 * row.ties) / total) * 100;
                  const opp = modelById.get(row.opponentId);
                  return (
                    <div key={row.opponentId} className="pa-h2h-card">
                      <div className="pa-h2h-top">
                        <span className="pa-h2h-opp">vs {opp?.label ?? row.opponentId}</span>
                        <span className="pa-h2h-pct">{scorePct.toFixed(1)}%</span>
                      </div>
                      <div className="pa-h2h-bar">
                        <div className="pa-h2h-w" style={{ width: `${winPct}%` }} />
                        <div className="pa-h2h-t" style={{ width: `${tiePct}%` }} />
                        <div className="pa-h2h-l" style={{ width: `${lossPct}%` }} />
                      </div>
                      <div className="pa-h2h-counts">
                        <span>W {winPct.toFixed(0)}%</span>
                        <span>T {tiePct.toFixed(0)}%</span>
                        <span>L {lossPct.toFixed(0)}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="pa-section" ref={inspectorRef}>
              <div className="pa-sec-head">
                <h2 className="pa-sec-title">Inspect parser outputs side by side</h2>
                <span className="pa-sec-note">
                  {summary.inspectableSamples} representative pages stratified across all 6 ParseArena document types
                </span>
              </div>

              <div className="pa-inspector">
                <div className="pa-insp-bar">
                  <fieldset className="pa-seg" aria-label="Filter inspectable pages by document type">
                    <button
                      type="button"
                      aria-pressed={sampleSubset === "all"}
                      onClick={() => {
                        setSampleSubset("all");
                        if (samples?.[0]) setSampleId(samples[0].id);
                      }}
                    >
                      All <span>{samples?.length ?? 0}</span>
                    </button>
                    {summary.subsets.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        aria-pressed={sampleSubset === sub.id}
                        onClick={() => {
                          setSampleSubset(sub.id);
                          const first = samples?.find((s) => s.subset === sub.id);
                          if (first) setSampleId(first.id);
                        }}
                      >
                        {sub.label}
                      </button>
                    ))}
                  </fieldset>

                  <select
                    aria-label="Choose page"
                    className="pa-select"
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
                    <div className="pa-chip-strip" title="Click a model to load into Parser A (Shift+click for Parser B)">
                      {summary.models.map((m) => {
                        const sc = currentSample.scores[m.id];
                        const cls = m.id === modelA ? " is-a" : m.id === modelB ? " is-b" : "";
                        return (
                          <button
                            key={m.id}
                            type="button"
                            className={`pa-score-chip${cls}`}
                            onClick={(e) => {
                              if (e.shiftKey) setModelB(m.id);
                              else setModelA(m.id);
                            }}
                          >
                            <span>{m.label}</span>
                            <b>{sc !== undefined ? sc.toFixed(1) : "—"}</b>
                          </button>
                        );
                      })}
                    </div>

                    <div className="pa-panes">
                      <div className="pa-pane">
                        <div className="pa-pane-head">
                          <strong style={{ fontSize: 13 }}>{currentSample.id}</strong>
                          <span className="pa-badge">
                            {currentSample.subsetLabel} · {currentSample.industryLabel}
                          </span>
                        </div>
                        <div className="pa-pane-body">
                          <img
                            className="pa-page-img"
                            src={currentSample.image}
                            alt={`ParseArena ${currentSample.id} (${currentSample.subsetLabel})`}
                            loading="lazy"
                          />
                          <div className="pa-page-meta">
                            <div>
                              Languages: {currentSample.languages.join(", ")} · Condition: {currentSample.visualCondition}
                              {currentSample.difficulty !== null ? ` · Difficulty: ${currentSample.difficulty}/10` : ""}
                            </div>
                            {currentSample.sourceUrl && /^https?:\/\//i.test(currentSample.sourceUrl) && (
                              <a href={currentSample.sourceUrl} target="_blank" rel="noopener noreferrer">
                                Source document
                              </a>
                            )}
                          </div>
                        </div>
                      </div>

                      {(
                        [
                          { key: "A", id: modelA, setId: setModelA, raw: rawA, setRaw: setRawA },
                          { key: "B", id: modelB, setId: setModelB, raw: rawB, setRaw: setRawB },
                        ] as const
                      ).map(({ key, id, setId, raw, setRaw }) => {
                        const out = currentSample.outputs[id];
                        const sc = currentSample.scores[id];
                        const reps = currentSample.repeats[id] ?? [];
                        return (
                          <div key={key} className="pa-pane">
                            <div className="pa-pane-head">
                              <select
                                aria-label={`Parser ${key}`}
                                className="pa-select"
                                value={id}
                                onChange={(e) => setId(e.target.value)}
                              >
                                {summary.models.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label} ({(currentSample.scores[m.id] ?? 0).toFixed(1)})
                                  </option>
                                ))}
                              </select>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                {sc !== undefined && (
                                  <span className={`pa-score-pill ${scoreTone(sc)}`} title={`3 repeats: ${reps.join(", ")}`}>
                                    {sc.toFixed(1)}/10
                                  </span>
                                )}
                                <button type="button" className="pa-inspect-btn" onClick={() => setRaw(!raw)}>
                                  {raw ? "Rendered" : "Raw"}
                                </button>
                              </div>
                            </div>
                            <div className="pa-pane-body">
                              {!out ? (
                                <p className="pa-sec-note">Loading output…</p>
                              ) : !out.ok ? (
                                <p style={{ color: "var(--bad)", fontSize: 13 }}>Parse failed: {out.error ?? "empty output"}</p>
                              ) : raw ? (
                                <pre className="pa-raw">{out.markdown}</pre>
                              ) : (
                                <RenderedMarkdown md={out.markdown} />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </section>

            <div className="pa-foot-cta">
              <div>
                <h2>Explore these examples, then test your own documents</h2>
                <p>Upload PDFs, DOCX, or PPTX files to run the same blind judge on your own document distribution.</p>
              </div>
              <Go className="pa-cta" to="/">
                Compare on your documents →
              </Go>
            </div>
          </>
        )}

        <SiteFoot />
      </div>
    </Shell>
  );
};
