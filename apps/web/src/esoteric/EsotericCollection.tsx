import { useEffect, useMemo, useState } from "react";
import { currentUser } from "../api.ts";
import { Icon } from "../ax/Icon.tsx";
import { Go, Shell, SiteBar, SiteFoot } from "../Nav.tsx";
import { ProviderMark } from "../ProviderMark.tsx";
import { navigate } from "../router.ts";
import { useCustomPageMeta } from "../seo.ts";
import {
  ESOTERIC_CHALLENGES,
  ESOTERIC_DOCUMENTS,
  type EsotericChallenge,
  type EsotericDocument,
  type EsotericResultsData,
  getFeaturedDocument,
  getRandomDocument,
  loadEsotericResults,
  PLANNED_PROVIDERS,
} from "./catalog.ts";
import { SubmitModal } from "./SubmitModal.tsx";
import "../parsearena.css";
import "./esoteric.css";

const fmtPrice = (per1k: number | null, note?: string) => {
  if (note) return note;
  if (per1k === null) return "TBD";
  const rounded = Math.round(per1k * 100) / 100;
  return Number.isInteger(rounded) ? `$${rounded}/1k` : `$${rounded.toFixed(2)}/1k`;
};

const docHref = (doc: EsotericDocument) => `/parsearena/esoteric/${doc.id}`;

export const EsotericCollection = () => {
  const user = currentUser();
  const featured = useMemo(() => getFeaturedDocument(), []);
  const [challengeFilter, setChallengeFilter] = useState<"all" | EsotericChallenge>("all");
  const [resultsFilter, setResultsFilter] = useState<"all" | EsotericChallenge>("all");
  const [submitOpen, setSubmitOpen] = useState(false);
  const [results, setResults] = useState<EsotericResultsData | null>(null);

  useCustomPageMeta({
    path: "/parsearena/esoteric",
    title: "The Esoteric Collection: the strangest PDFs on the internet · ParseJudge",
    description:
      "Government experiments, questionable design decisions and century-old maps. Explore 10 of the strangest PDFs on the internet and see how AI document parsers handle them.",
    image: featured.previewImage,
  });

  useEffect(() => {
    let alive = true;
    loadEsotericResults().then((data) => {
      if (alive) setResults(data);
    });
    return () => {
      alive = false;
    };
  }, []);

  const galleryDocs = useMemo(() => {
    if (challengeFilter === "all") {
      return ESOTERIC_DOCUMENTS.filter((d) => d.id !== featured.id);
    }
    return ESOTERIC_DOCUMENTS.filter((d) => d.categories.includes(challengeFilter));
  }, [challengeFilter, featured.id]);

  const challengeCounts = useMemo(() => {
    const map = new Map<EsotericChallenge, number>();
    for (const c of ESOTERIC_CHALLENGES) {
      map.set(c, ESOTERIC_DOCUMENTS.filter((d) => d.categories.includes(c)).length);
    }
    return map;
  }, []);

  const openSurprise = () => {
    const pick = getRandomDocument();
    navigate(docHref(pick));
  };

  const hasLiveResults = results !== null && results.models.length > 0 && results.status !== "pending";

  const filteredDocsForResults = useMemo(
    () => (resultsFilter === "all" ? ESOTERIC_DOCUMENTS : ESOTERIC_DOCUMENTS.filter((d) => d.categories.includes(resultsFilter))),
    [resultsFilter],
  );

  return (
    <Shell topbar={<SiteBar user={user} active="examples" />} label="Esoteric PDFs">
      <div className="es-shell-wrap">
        <main className="es-page">
          {/* Dataset switcher: standard 2,000-page benchmark stays default at /parsearena */}
          <div className="pa-dataset-tabs" role="tablist" aria-label="Dataset collection">
            <button type="button" role="tab" aria-selected={false} className="pa-ds-tab" onClick={() => navigate("/parsearena")}>
              Standard dataset (2,000 pages)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={true}
              className="pa-ds-tab is-active"
              onClick={() => navigate("/parsearena/esoteric")}
            >
              Esoteric PDFs
            </button>
          </div>

          {/* Editorial Hero */}
          <header className="es-hero">
            <span className="es-eyebrow">PARSEJUDGE / THE ESOTERIC COLLECTION</span>
            <h1 className="es-title">The strangest PDFs on the internet</h1>
            <p className="es-subtext">
              Government experiments, questionable design decisions and century-old maps. We collected some unusually interesting
              documents and asked different AI models to make sense of them.
            </p>
            <div className="es-hero-actions">
              <button type="button" className="es-btn-primary" onClick={() => setSubmitOpen(true)}>
                <span>Submit a PDF</span>
                <Icon name="arrow-right" />
              </button>
              <button type="button" className="es-btn-secondary" onClick={openSurprise}>
                <span>Surprise me</span>
              </button>
              <Go to="/?own=1#own-documents" className="es-inline-link">
                Test your own documents →
              </Go>
            </div>
          </header>

          {/* Featured Document Spotlight */}
          <section className="es-section" aria-labelledby="es-featured-heading">
            <div className="es-section-head">
              <div>
                <p className="es-section-kicker">Featured document</p>
                <h2 id="es-featured-heading" className="es-section-title">
                  {featured.number} / {featured.title}
                </h2>
              </div>
              <span className="es-mono-muted">{ESOTERIC_DOCUMENTS.length} documents in collection</span>
            </div>

            <button
              type="button"
              className="es-featured"
              onClick={() => navigate(docHref(featured))}
              aria-label={`Explore ${featured.title}`}
            >
              <div className="es-featured-stage" style={{ backgroundColor: featured.accentColor }}>
                <div className="es-sheet es-sheet-primary">
                  <img
                    src={featured.previewImage}
                    alt={`${featured.title}, page ${featured.featuredPage} preview`}
                    loading="eager"
                  />
                </div>
                {featured.secondaryPreviewImage && (
                  <div className="es-sheet es-sheet-secondary">
                    <img
                      src={featured.secondaryPreviewImage}
                      alt={`${featured.title}, companion diagram preview`}
                      loading="eager"
                    />
                  </div>
                )}
                <span className="es-sheet-caption">
                  Pages {featured.featuredPage} &amp; {featured.featuredPage + 1} of {featured.totalPages}
                </span>
              </div>

              <div className="es-featured-body">
                <div className="es-featured-meta">
                  <span className="es-num-pill">{featured.number}</span>
                  <span className="es-featured-badge">Featured</span>
                  <span>{featured.year}</span>
                  <span>·</span>
                  <span>{featured.totalPages} pages</span>
                </div>
                <h3 className="es-featured-title">{featured.title}</h3>
                <p className="es-featured-subtitle">{featured.subtitle}</p>
                <p className="es-featured-desc">{featured.cardDescription}</p>
                <div className="es-tag-row">
                  {featured.categories.map((cat) => (
                    <span key={cat} className="es-tag">
                      {cat}
                    </span>
                  ))}
                  {featured.parsingChallenges.slice(0, 2).map((ch) => (
                    <span key={ch} className="es-tag">
                      {ch}
                    </span>
                  ))}
                </div>
                <span className="es-featured-cta">
                  Explore PDF <Icon name="arrow-right" />
                </span>
              </div>
            </button>
          </section>

          {/* Explore the Collection Gallery */}
          <section className="es-section" aria-labelledby="es-gallery-heading">
            <div className="es-section-head">
              <div>
                <p className="es-section-kicker">Explore the collection</p>
                <h2 id="es-gallery-heading" className="es-section-title">
                  Curated archival specimens
                </h2>
              </div>
              <span className="es-mono-muted">Click any document to inspect pages and parser outputs</span>
            </div>

            <div className="es-filter-bar" role="tablist" aria-label="Filter collection by parsing challenge">
              <button
                type="button"
                role="tab"
                aria-selected={challengeFilter === "all"}
                className={`es-filter-pill${challengeFilter === "all" ? " is-active" : ""}`}
                onClick={() => setChallengeFilter("all")}
              >
                All documents <span className="es-filter-cnt">{ESOTERIC_DOCUMENTS.length}</span>
              </button>
              {ESOTERIC_CHALLENGES.map((challenge) => {
                const count = challengeCounts.get(challenge) ?? 0;
                return (
                  <button
                    key={challenge}
                    type="button"
                    role="tab"
                    aria-selected={challengeFilter === challenge}
                    className={`es-filter-pill${challengeFilter === challenge ? " is-active" : ""}`}
                    onClick={() => setChallengeFilter(challenge)}
                  >
                    {challenge} <span className="es-filter-cnt">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="es-grid">
              {galleryDocs.map((doc) => (
                <button key={doc.id} type="button" className="es-card" onClick={() => navigate(docHref(doc))}>
                  <div className="es-card-stage" style={{ backgroundColor: doc.accentColor }}>
                    <span className="es-card-num">{doc.number}</span>
                    <span className="es-card-year">{doc.year}</span>
                    <div className="es-card-sheet">
                      <img src={doc.previewImage} alt={`${doc.title} preview`} loading="lazy" />
                    </div>
                  </div>
                  <div className="es-card-body">
                    <h3 className="es-card-title">{doc.title}</h3>
                    <p className="es-card-desc">{doc.cardDescription}</p>
                    <div className="es-tag-row">
                      {doc.categories.map((cat) => (
                        <span key={cat} className="es-tag">
                          {cat}
                        </span>
                      ))}
                    </div>
                    <div className="es-card-foot">
                      <span className="es-card-pages">
                        {doc.pages.length} curated {doc.pages.length === 1 ? "view" : "pages"}
                      </span>
                      <span className="es-card-action">
                        Inspect <Icon name="arrow-right" />
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* How did the parsers do? */}
          <section className="es-section" aria-labelledby="es-results-heading">
            <div className="es-section-head">
              <div>
                <p className="es-section-kicker">Benchmark comparison</p>
                <h2 id="es-results-heading" className="es-section-title">
                  How did the parsers do?
                </h2>
                <p className="es-section-sub">
                  These results are based exclusively on this collection of unusual documents. For a broader comparison, explore
                  our{" "}
                  <Go to="/parsearena" className="es-inline-link" style={{ padding: 0 }}>
                    standard 2,000-page dataset
                  </Go>
                  .
                </p>
              </div>
            </div>

            <div className="es-results-card">
              <div className="es-filter-bar" role="tablist" aria-label="Filter comparison by parsing challenge">
                <button
                  type="button"
                  role="tab"
                  aria-selected={resultsFilter === "all"}
                  className={`es-filter-pill${resultsFilter === "all" ? " is-active" : ""}`}
                  onClick={() => setResultsFilter("all")}
                >
                  All documents <span className="es-filter-cnt">{ESOTERIC_DOCUMENTS.length}</span>
                </button>
                {ESOTERIC_CHALLENGES.map((challenge) => (
                  <button
                    key={challenge}
                    type="button"
                    role="tab"
                    aria-selected={resultsFilter === challenge}
                    className={`es-filter-pill${resultsFilter === challenge ? " is-active" : ""}`}
                    onClick={() => setResultsFilter(challenge)}
                  >
                    {challenge} <span className="es-filter-cnt">{challengeCounts.get(challenge) ?? 0}</span>
                  </button>
                ))}
              </div>

              {!hasLiveResults ? (
                <div className="es-pending-banner" role="status">
                  <div>
                    <span className="es-pending-pill">Evaluation pending approval</span>
                    <h3 className="es-pending-title">Curated evaluation run has not been executed yet</h3>
                    <p className="es-pending-text">
                      No scores or parser outputs are fabricated in this preview. Once the curated evaluation run is approved,
                      this table will populate with live blind-judge accuracy scores, per-document breakdowns, head-to-head win
                      rates and disagreement highlights across the {filteredDocsForResults.length} selected documents.
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="es-table-wrap">
                <table className="es-table">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th>Provider</th>
                      <th>List price</th>
                      <th>Equal-weight score</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hasLiveResults
                      ? results.models.map((m) => (
                          <tr key={m.id}>
                            <td>
                              <span className="es-provider-cell">
                                <ProviderMark provider={m.provider} size={18} />
                                {m.label}
                              </span>
                            </td>
                            <td className="es-mono-muted">{m.provider}</td>
                            <td className="es-mono-muted">{fmtPrice(m.listPricePer1k)}</td>
                            <td className="es-mono-muted">
                              {m.macroMean !== null ? `${m.macroMean.toFixed(2)} / 10` : "Pending"}
                            </td>
                            <td>
                              <span className="es-status-tag">Scored</span>
                            </td>
                          </tr>
                        ))
                      : PLANNED_PROVIDERS.map((p) => (
                          <tr key={p.id}>
                            <td>
                              <span className="es-provider-cell">
                                <ProviderMark provider={p.provider} size={18} />
                                {p.label}
                              </span>
                            </td>
                            <td className="es-mono-muted">{p.provider}</td>
                            <td className="es-mono-muted">{fmtPrice(p.listPricePer1k, p.note)}</td>
                            <td className="es-mono-muted">Pending</td>
                            <td>
                              <span className="es-status-tag">Awaiting run</span>
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>

              <div className="es-method-grid">
                <div className="es-method-box">
                  <h3>Equal-weight document averaging</h3>
                  <p>
                    Documents range from 1 to 60 pages. Headline rankings average each document equally so long PDFs (NASA, CDC,
                    Gateway) do not drown out single-sheet artifacts like the 1915 map.
                  </p>
                </div>
                <div className="es-method-box">
                  <h3>Text extraction vs. visual comprehension</h3>
                  <p>
                    ParseJudge scores text and label fidelity on rendered page images. High scores on maps, diagrams or comics
                    measure visible text extraction, not spatial or visual reasoning.
                  </p>
                </div>
                <div className="es-method-box">
                  <h3>Separate from the 2,000-page benchmark</h3>
                  <p>
                    Esoteric documents are scored with the same blind judge but never mixed into the standard 2,000-page
                    comparison. Historical texts are checked for training-data overlap before publishing.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Community Submission CTA */}
          <section className="es-submit-cta" aria-labelledby="es-submit-heading">
            <div>
              <h2 id="es-submit-heading">Surely you have something weirder</h2>
              <p>
                A government report from 1963? A 400-page instruction manual for a toaster? Nominate a strange PDF for the public
                collection, or run your own private documents through ParseJudge.
              </p>
            </div>
            <div className="es-submit-actions">
              <button type="button" className="es-btn-primary" onClick={() => setSubmitOpen(true)}>
                <span>Submit a PDF</span>
                <Icon name="arrow-right" />
              </button>
              <Go to="/?own=1#own-documents" className="es-btn-secondary">
                <span>Test your own documents</span>
              </Go>
            </div>
          </section>
        </main>
        <SiteFoot />
      </div>

      <SubmitModal open={submitOpen} onClose={() => setSubmitOpen(false)} />
    </Shell>
  );
};
