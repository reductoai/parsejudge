import DOMPurify from "dompurify";
import { useCallback, useEffect, useMemo, useState } from "react";
import { currentUser } from "../api.ts";
import { Icon } from "../ax/Icon.tsx";
import { parseMarkdown } from "../math.ts";
import { Go, Shell, SiteBar, SiteFoot } from "../Nav.tsx";
import { ProviderMark } from "../ProviderMark.tsx";
import { navigate } from "../router.ts";
import { useCustomPageMeta } from "../seo.ts";
import { useZoom, ZoomControls, ZoomImage } from "../ZoomImage.tsx";
import {
  ESOTERIC_DOCUMENTS,
  type EsotericPageParse,
  type EsotericResultsData,
  getDocumentById,
  getRandomDocument,
  loadEsotericResults,
  PLANNED_PROVIDERS,
} from "./catalog.ts";
import "./esoteric.css";

interface EsotericDocumentProps {
  readonly slug: string;
  readonly initialPage: number | null;
  readonly initialProviderA: string | null;
  readonly initialProviderB: string | null;
  readonly initialCompare: boolean;
}

const buildDocUrl = (slug: string, pageNumber: number, providerA: string, providerB: string, compare: boolean) => {
  const params = new URLSearchParams();
  params.set("page", String(pageNumber));
  params.set("a", providerA);
  if (compare) {
    params.set("compare", "1");
    params.set("b", providerB);
  }
  return `/parsearena/esoteric/${encodeURIComponent(slug)}?${params.toString()}`;
};

const renderParsedMarkdown = (raw: string): string => DOMPurify.sanitize(parseMarkdown(raw));

export const EsotericDocument = ({
  slug,
  initialPage,
  initialProviderA,
  initialProviderB,
  initialCompare,
}: EsotericDocumentProps) => {
  const user = currentUser();
  const doc = useMemo(() => getDocumentById(slug), [slug]);
  const docIndex = useMemo(() => (doc ? ESOTERIC_DOCUMENTS.findIndex((d) => d.id === doc.id) : -1), [doc]);

  const [results, setResults] = useState<EsotericResultsData | null>(null);
  const [copied, setCopied] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const firstProvider = PLANNED_PROVIDERS[0];
  const fifthProvider = PLANNED_PROVIDERS[4] ?? firstProvider;
  const defaultProviderA = firstProvider?.id ?? "reducto_r1_latest";
  const defaultProviderB = fifthProvider?.id ?? "datalab_accurate";

  const [providerA, setProviderA] = useState(
    initialProviderA && PLANNED_PROVIDERS.some((p) => p.id === initialProviderA) ? initialProviderA : defaultProviderA,
  );
  const [providerB, setProviderB] = useState(
    initialProviderB && PLANNED_PROVIDERS.some((p) => p.id === initialProviderB) ? initialProviderB : defaultProviderB,
  );
  const [compareMode, setCompareMode] = useState(initialCompare);

  const defaultPageIdx = useMemo(() => {
    if (!doc) return 0;
    if (initialPage !== null) {
      const idx = doc.pages.findIndex((p) => p.page === initialPage);
      if (idx >= 0) return idx;
    }
    const featIdx = doc.pages.findIndex((p) => p.page === doc.featuredPage);
    return Math.max(featIdx, 0);
  }, [doc, initialPage]);

  const [pageIdx, setPageIdx] = useState(defaultPageIdx);

  useEffect(() => {
    setPageIdx(defaultPageIdx);
  }, [defaultPageIdx]);

  useEffect(() => {
    let alive = true;
    loadEsotericResults().then((data) => {
      if (alive) setResults(data);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [fullscreen]);

  const activePage = doc ? (doc.pages[pageIdx] ?? doc.pages[0] ?? null) : null;
  const zoomState = useZoom();

  const syncUrl = useCallback(
    (nextPageNumber: number, nextA: string, nextB: string, nextCompare: boolean) => {
      if (!doc) return;
      const nextUrl = buildDocUrl(doc.id, nextPageNumber, nextA, nextB, nextCompare);
      history.replaceState(null, "", nextUrl);
    },
    [doc],
  );

  useCustomPageMeta(
    doc
      ? {
          path: `/parsearena/esoteric/${doc.id}`,
          title: `${doc.title} (${doc.year}) · Esoteric PDFs · ParseJudge`,
          description: doc.cardDescription,
          image: doc.previewImage,
        }
      : {
          path: "/parsearena/esoteric",
          title: "Document not found · Esoteric PDFs · ParseJudge",
          description: "Explore the Esoteric Collection on ParseJudge.",
        },
  );

  if (!doc || !activePage) {
    return (
      <Shell topbar={<SiteBar user={user} active="examples" />} label="Document not found">
        <div className="es-shell-wrap">
          <main className="es-page">
            <div className="es-results-card" style={{ marginTop: 32 }}>
              <h1 className="es-section-title">Document not found</h1>
              <p className="es-pending-text">That specimen is not in the Esoteric Collection yet.</p>
              <div className="es-hero-actions" style={{ marginTop: 18 }}>
                <Go to="/parsearena/esoteric" className="es-btn-primary">
                  Back to Esoteric Collection
                </Go>
              </div>
            </div>
          </main>
          <SiteFoot />
        </div>
      </Shell>
    );
  }

  const prevDoc = ESOTERIC_DOCUMENTS[(docIndex - 1 + ESOTERIC_DOCUMENTS.length) % ESOTERIC_DOCUMENTS.length] ?? doc;
  const nextDoc = ESOTERIC_DOCUMENTS[(docIndex + 1) % ESOTERIC_DOCUMENTS.length] ?? doc;

  const selectPage = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(doc.pages.length - 1, nextIdx));
    const target = doc.pages[clamped];
    if (!target) return;
    setPageIdx(clamped);
    zoomState.setZoom(1);
    syncUrl(target.page, providerA, providerB, compareMode);
  };

  const handleProviderAChange = (nextA: string) => {
    setProviderA(nextA);
    syncUrl(activePage.page, nextA, providerB, compareMode);
  };

  const handleProviderBChange = (nextB: string) => {
    setProviderB(nextB);
    syncUrl(activePage.page, providerA, nextB, compareMode);
  };

  const toggleCompare = () => {
    const next = !compareMode;
    setCompareMode(next);
    syncUrl(activePage.page, providerA, providerB, next);
  };

  const copyShareLink = async () => {
    const url = `${location.origin}${buildDocUrl(doc.id, activePage.page, providerA, providerB, compareMode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy shareable link:", url);
    }
  };

  const lookupParse = (modelId: string): EsotericPageParse | null => {
    const pageKey = `${doc.id}:p${activePage.page}`;
    return results?.parses?.[pageKey]?.[modelId] ?? null;
  };

  const parseA = lookupParse(providerA);
  const parseB = compareMode ? lookupParse(providerB) : null;
  const metaA = PLANNED_PROVIDERS.find((p) => p.id === providerA) ?? firstProvider;
  const metaB = PLANNED_PROVIDERS.find((p) => p.id === providerB) ?? fifthProvider;

  const renderOutputPane = (
    label: string,
    providerKey: string,
    parse: EsotericPageParse | null,
    selectedId: string,
    onChange: (id: string) => void,
    selectLabel: string,
  ) => (
    <div className="es-output-pane">
      <div className="es-pane-bar">
        <span className="es-provider-cell">
          <ProviderMark provider={providerKey} size={16} />
          <span>{label}</span>
        </span>
        <div className="es-toolbar-group">
          {parse?.score !== null && parse?.score !== undefined ? (
            <span className="es-score-chip">{parse.score.toFixed(1)} / 10</span>
          ) : (
            <span className="es-status-tag">Pending</span>
          )}
          <select className="es-select" aria-label={selectLabel} value={selectedId} onChange={(e) => onChange(e.target.value)}>
            {PLANNED_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="es-output-body">
        {parse?.markdown ? (
          <div
            className="md"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized with DOMPurify
            dangerouslySetInnerHTML={{ __html: renderParsedMarkdown(parse.markdown) }}
          />
        ) : (
          <div className="es-output-pending" role="status">
            <span className="es-pending-pill">Parse pending approval</span>
            <h3>No precomputed output for {label} yet</h3>
            <p>
              We do not fabricate parser outputs or scores. Once the curated evaluation run is approved, the real Markdown output
              and blind-judge findings for <strong>{activePage.label}</strong> will appear here side by side with the original
              page.
            </p>
            <p className="es-mono-muted">
              Target preset: {selectedId} · Page {activePage.page} of {doc.totalPages}
            </p>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <Shell topbar={<SiteBar user={user} active="examples" />} label={doc.title}>
      <div className="es-shell-wrap">
        <main className="es-page">
          <div className="es-doc-topbar">
            <Go to="/parsearena/esoteric" className="es-back-btn">
              ← Back to collection
            </Go>
            <span className="es-doc-counter">
              {doc.number} / {String(ESOTERIC_DOCUMENTS.length).padStart(3, "0")}
            </span>
          </div>

          <header className="es-doc-header">
            <div className="es-doc-header-main">
              <h1 className="es-doc-title">{doc.title}</h1>
              <p className="es-doc-subtitle">
                {doc.subtitle} · {doc.year} · {doc.totalPages} {doc.totalPages === 1 ? "page" : "pages"}
              </p>
              {doc.description.map((paragraph) => (
                <p key={paragraph} className="es-doc-desc">
                  {paragraph}
                </p>
              ))}
            </div>
            <div className="es-doc-header-actions">
              <a href={doc.sourceUrl} target="_blank" rel="noopener noreferrer" className="es-btn-secondary">
                <span>Original source</span>
                <Icon name="arrow-right" />
              </a>
              <button type="button" className="es-btn-primary" onClick={copyShareLink}>
                <span>{copied ? "Link copied" : "Share comparison"}</span>
              </button>
            </div>
          </header>

          <section className="es-viewer-shell" aria-label="Document comparison viewer">
            <div className="es-viewer-toolbar">
              <div className="es-toolbar-group">
                <button type="button" className="es-tool-btn" disabled={pageIdx <= 0} onClick={() => selectPage(pageIdx - 1)}>
                  ← Previous
                </button>
                <span className="es-page-pill">
                  {activePage.label} ({pageIdx + 1}/{doc.pages.length})
                </span>
                <button
                  type="button"
                  className="es-tool-btn"
                  disabled={pageIdx >= doc.pages.length - 1}
                  onClick={() => selectPage(pageIdx + 1)}
                >
                  Next →
                </button>
              </div>

              <div className="es-toolbar-group">
                <ZoomControls zoom={zoomState.zoom} onZoom={(z) => zoomState.setZoom(z)} />
                <button type="button" className="es-tool-btn" onClick={() => setFullscreen(true)}>
                  Full screen
                </button>
                <button type="button" className={`es-tool-btn${compareMode ? " is-active" : ""}`} onClick={toggleCompare}>
                  {compareMode ? "Single model" : "Compare another model"}
                </button>
              </div>
            </div>

            {doc.pages.length > 1 && (
              <div className="es-page-strip" role="tablist" aria-label="Curated document pages">
                {doc.pages.map((pg, idx) => (
                  <button
                    key={`${doc.id}-${pg.page}-${pg.label}`}
                    type="button"
                    role="tab"
                    aria-selected={idx === pageIdx}
                    className={`es-page-chip${idx === pageIdx ? " is-active" : ""}`}
                    onClick={() => selectPage(idx)}
                  >
                    <span className="es-page-chip-num">p.{pg.page}</span>
                    <span>{pg.label}</span>
                  </button>
                ))}
              </div>
            )}

            <div className={`es-viewer-grid${compareMode ? " is-compare" : ""}`}>
              <div className="es-image-pane">
                <div className="es-pane-bar">
                  <span>Original document</span>
                  <span className="es-mono-muted">Page {activePage.page}</span>
                </div>
                <div className="es-zoom-canvas" style={{ backgroundColor: doc.accentColor }}>
                  <ZoomImage src={activePage.image} alt={`${doc.title}, ${activePage.label}`} state={zoomState} />
                </div>
                {activePage.caption && <div className="es-page-caption">{activePage.caption}</div>}
              </div>

              {metaA &&
                renderOutputPane(
                  metaA.label,
                  metaA.provider,
                  parseA,
                  providerA,
                  handleProviderAChange,
                  "Select primary parser model",
                )}

              {compareMode &&
                metaB &&
                renderOutputPane(
                  metaB.label,
                  metaB.provider,
                  parseB,
                  providerB,
                  handleProviderBChange,
                  "Select second parser model to compare",
                )}
            </div>
          </section>

          <section className="es-doc-details-grid">
            <div className="es-editorial-card">
              <h2>What makes this document difficult?</h2>
              <ul className="es-challenge-list">
                {doc.parsingChallenges.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <div className="es-explore-box">
                <strong>What to look for</strong>
                {doc.whatToExplore}
              </div>
              {doc.methodologyNote && (
                <div className="es-caveat-box">
                  <strong>Evaluation note:</strong> {doc.methodologyNote}
                </div>
              )}
            </div>

            <div className="es-editorial-card">
              <h2>Archival metadata &amp; source</h2>
              <p className="es-pending-text" style={{ marginBottom: 14 }}>
                <strong>Source:</strong>{" "}
                <a
                  href={doc.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="es-inline-link"
                  style={{ padding: 0 }}
                >
                  {doc.sourceLabel}
                </a>
                {doc.secondarySourceUrl && doc.secondarySourceLabel && (
                  <>
                    {" · "}
                    <a
                      href={doc.secondarySourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="es-inline-link"
                      style={{ padding: 0 }}
                    >
                      {doc.secondarySourceLabel}
                    </a>
                  </>
                )}
              </p>
              <p className="es-pending-text" style={{ marginBottom: 14 }}>
                <strong>Attribution:</strong> {doc.attribution}
              </p>
              <div className="es-tag-row" style={{ marginBottom: 18 }}>
                {doc.categories.map((cat) => (
                  <span key={cat} className="es-tag">
                    {cat}
                  </span>
                ))}
              </div>
              <div className="es-explore-box" style={{ marginTop: 0 }}>
                <strong>Evaluation status</strong>
                {results && results.status !== "pending"
                  ? `Evaluated on ${results.evaluatedAt ?? "latest run"} with ${results.judgeModel ?? "compare-v4"}.`
                  : "Pending approval of the curated evaluation run. Real per-page scores and verified error highlights will populate here automatically once run."}
              </div>
            </div>
          </section>

          <nav className="es-doc-nav" aria-label="Browse adjacent documents">
            <button type="button" className="es-doc-nav-btn" onClick={() => navigate(`/parsearena/esoteric/${prevDoc.id}`)}>
              <span>←</span>
              <span>
                <span className="es-doc-nav-sub">Previous PDF · {prevDoc.number}</span>
                {prevDoc.title}
              </span>
            </button>

            <button
              type="button"
              className="es-btn-secondary"
              onClick={() => navigate(`/parsearena/esoteric/${getRandomDocument(doc.id).id}`)}
            >
              Surprise me
            </button>

            <button
              type="button"
              className="es-doc-nav-btn is-next"
              onClick={() => navigate(`/parsearena/esoteric/${nextDoc.id}`)}
            >
              <span>
                <span className="es-doc-nav-sub">Next PDF · {nextDoc.number}</span>
                {nextDoc.title}
              </span>
              <span>→</span>
            </button>
          </nav>
        </main>
        <SiteFoot />
      </div>

      {fullscreen && (
        // biome-ignore lint/a11y/useKeyWithClickEvents: Escape key closes the lightbox via window listener.
        <div
          className="es-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`${doc.title}, ${activePage.label}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setFullscreen(false);
          }}
        >
          <div className="es-lightbox-bar">
            <span className="es-mono-muted" style={{ color: "#e5e5e5" }}>
              {doc.number} / {doc.title} · {activePage.label}
            </span>
            <button type="button" className="es-tool-btn" onClick={() => setFullscreen(false)}>
              Close (Esc)
            </button>
          </div>
          <div className="es-lightbox-body">
            <img src={activePage.image} alt={`${doc.title}, ${activePage.label}`} />
          </div>
        </div>
      )}
    </Shell>
  );
};
