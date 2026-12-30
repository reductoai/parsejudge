import { useEffect, useMemo, useRef, useState } from "react";
import { api, auth, currentUser, DRAFT_KEY, type Draft, type Preset, type RunListItem } from "./api.ts";
import { Icon } from "./ax/Icon.tsx";
import { Go, Shell, SiteBar, SiteFoot } from "./Nav.tsx";
import { byokFields, providerName, providerRank, shortName } from "./names.ts";
import { ProviderMark, SUPPORTED_PROVIDERS } from "./ProviderMark.tsx";
import { navigate } from "./router.ts";
import { SignIn } from "./SignIn.tsx";
import "./landing-paths.css";

const MAX_PAGES_PER_RUN = 1000;

type SampleCategory = "All" | "Healthcare" | "Finance" | "Insurance" | "Legal";

interface SampleDocument {
  readonly id: string;
  readonly filename: string;
  readonly thumbnail: string;
  readonly category: Exclude<SampleCategory, "All">;
  readonly title: string;
  readonly detail: string;
  readonly pages: number;
}

const SAMPLE_CATEGORIES: ReadonlyArray<SampleCategory> = ["All", "Healthcare", "Finance", "Insurance", "Legal"];

const SAMPLE_DOCUMENTS: ReadonlyArray<SampleDocument> = [
  {
    id: "healthcare-parse",
    filename: "healthcare-parse.pdf",
    thumbnail: "/samples/healthcare-parse.webp",
    category: "Healthcare",
    title: "Casualty Care Card",
    detail: "Handwriting, checkboxes & body diagrams",
    pages: 2,
  },
  {
    id: "brokerage-statement",
    filename: "brokerage-statement.pdf",
    thumbnail: "/samples/brokerage-statement.webp",
    category: "Finance",
    title: "Brokerage Statement",
    detail: "Multi-table holdings & pie chart",
    pages: 3,
  },
  {
    id: "financial-update",
    filename: "financial-update.pdf",
    thumbnail: "/samples/financial-update.webp",
    category: "Insurance",
    title: "Actuarial Loss Report",
    detail: "Sparse triangle tables & footnotes",
    pages: 3,
  },
  {
    id: "redlined-regulation",
    filename: "redlined-regulation.pdf",
    thumbnail: "/samples/redlined-regulation.webp",
    category: "Legal",
    title: "Redlined Regulation",
    detail: "Inline strikethroughs & insertions",
    pages: 8,
  },
];

const SampleModal = ({
  selectedIds,
  loadingId,
  onPick,
  onClose,
}: {
  readonly selectedIds: ReadonlySet<string>;
  readonly loadingId: string | null;
  readonly onPick: (sample: SampleDocument) => void;
  readonly onClose: () => void;
}) => {
  const [category, setCategory] = useState<SampleCategory>("All");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  const visible = category === "All" ? SAMPLE_DOCUMENTS : SAMPLE_DOCUMENTS.filter((s) => s.category === category);
  return (
    <div className="pjx">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a backdrop click closes the modal; Escape does the same from the keyboard. */}
      <div className="modal-backdrop open" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="modal sample-modal" role="dialog" aria-modal="true" aria-label="Try a sample document">
          <div className="sm-head">
            <div>
              <h2 className="sm-title">Try a sample</h2>
              <p className="sm-sub">Pick a sample document to load straight into your evaluation.</p>
            </div>
            <button type="button" className="m-close" aria-label="Close" onClick={onClose}>
              <Icon name="x" />
            </button>
          </div>
          <div className="sm-tabs" role="tablist" aria-label="Sample categories">
            {SAMPLE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={category === cat}
                className={`sm-tab${category === cat ? " is-on" : ""}`}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="sm-grid">
            {visible.map((sample) => {
              const added = selectedIds.has(sample.id);
              const loading = loadingId === sample.id;
              return (
                <button
                  key={sample.id}
                  type="button"
                  className={`sm-card${added ? " is-added" : ""}`}
                  disabled={added || loadingId !== null}
                  onClick={() => onPick(sample)}
                >
                  <div className="sm-thumb">
                    <img src={sample.thumbnail} alt={sample.title} loading="lazy" />
                  </div>
                  <div className="sm-card-body">
                    <div className="sm-card-title">{sample.title}</div>
                    <div className="sm-card-detail">{sample.detail}</div>
                    <div className="sm-card-foot">
                      <span className="sm-badge">{sample.category}</span>
                      <span className="sm-pages">
                        {loading ? (
                          "Loading…"
                        ) : added ? (
                          <>
                            <Icon name="check" />
                            Selected
                          </>
                        ) : (
                          plural(sample.pages, "page")
                        )}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

/** A PDF's page count, read in the browser so an oversized file is refused before it uploads. Undefined when unknown. */
const countPages = async (file: File): Promise<number | undefined> => {
  if (!file.name.toLowerCase().endsWith(".pdf")) return undefined;
  try {
    const { PDFDocument } = await import("pdf-lib");
    const pdf = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false });
    return pdf.getPageCount();
  } catch {
    return undefined;
  }
};

const DOCUMENT_NAME = /\.(pdf|docx|pptx)$/i;
const isZip = (file: File) => file.name.toLowerCase().endsWith(".zip");
const baseName = (path: string) => path.split("/").pop() ?? path;
// Finder and Office leave resource forks and lock files beside the real documents.
const isJunk = (path: string) => path.startsWith("__MACOSX/") || /^[.~]/.test(baseName(path));

/** The PDF, DOCX and PPTX files inside a .zip, at any depth. */
const unzipDocuments = async (zip: File): Promise<ReadonlyArray<File>> => {
  const { unzip } = await import("fflate");
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(bytes, { filter: (f) => DOCUMENT_NAME.test(f.name) && !isJunk(f.name) }, (error, out) =>
      error ? reject(error) : resolve(out),
    ),
  );
  return Object.entries(entries)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([path, data]) => new File([data as Uint8Array<ArrayBuffer>], baseName(path)));
};

interface Upload {
  readonly id: string;
  readonly name: string;
  readonly format: string;
  readonly sampleId?: string;
  readonly documentId?: string;
  readonly pageCount?: number;
  /** Counted in the browser before upload, for PDFs. */
  readonly localPages?: number;
  /** Share of bytes sent, 0 to 1. */
  readonly sent?: number;
  /** A .zip whose documents are still being extracted. */
  readonly unzipping?: boolean;
  readonly error?: string;
}

const price = (usdPerThousand: number) =>
  usdPerThousand < 10 ? String(Math.round(usdPerThousand * 100) / 100) : String(Math.round(usdPerThousand));
const modeCost = (p: Preset) =>
  p.listPriceUsdPerPage === null
    ? "–"
    : p.maxListPriceUsdPerPage === undefined
      ? `$${price(p.listPriceUsdPerPage * 1000)}`
      : `$${price(p.listPriceUsdPerPage * 1000)}–${price(p.maxListPriceUsdPerPage * 1000)}`;
const perK = (presets: ReadonlyArray<Preset>) => {
  const prices = presets
    .flatMap((p) => [p.listPriceUsdPerPage, p.maxListPriceUsdPerPage ?? p.listPriceUsdPerPage])
    .filter((usd) => usd !== null)
    .map((usd) => usd * 1000);
  if (prices.length === 0) return "–";
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  return lo === hi ? `$${price(lo)} / 1k pages` : `$${price(lo)}–${price(hi)} / 1k pages`;
};
const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
const runDate = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** The API key popover (.fb-menu chrome), placed under the row's side slot and kept in the viewport. */
const KeyMenu = ({
  provider,
  anchor,
  initial,
  onSave,
  onClose,
  zdr,
}: {
  readonly provider: string;
  readonly anchor: HTMLElement;
  readonly initial?: Readonly<Record<string, string>> | undefined;
  readonly zdr: boolean;
  readonly onSave: (creds: Record<string, string>) => void;
  readonly onClose: () => void;
}) => {
  const fields = byokFields(provider);
  const menu = useRef<HTMLDivElement>(null);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((field) => [field.key, initial?.[field.key] ?? ""])),
  );
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    const el = menu.current;
    if (el === null) return;
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const top = r.bottom + 6 + h > innerHeight - 8 ? r.top - 6 - h : r.bottom + 6;
    setAt({ left: Math.max(8, Math.min(r.right - w, innerWidth - 8 - w)), top: Math.max(8, top) });
    el.querySelector("input")?.focus();
  }, [anchor]);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!menu.current?.contains(t) && !t.closest("[data-key],[data-m],[data-all]")) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const scroll = () => onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    document.querySelector(".content-pane")?.addEventListener("scroll", scroll);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      document.querySelector(".content-pane")?.removeEventListener("scroll", scroll);
    };
  }, [onClose]);
  const ready = fields.every((field) => field.optional || (values[field.key] ?? "").trim().length > 0);
  const save = () => {
    if (!ready) return;
    onSave(
      Object.fromEntries(
        fields.flatMap((field) => {
          const trimmed = (values[field.key] ?? "").trim();
          return trimmed.length > 0 ? [[field.key, trimmed]] : [];
        }),
      ),
    );
  };
  return (
    <div ref={menu} className="fb-menu pv-key-menu" style={at ? { left: at.left, top: at.top } : { left: -9999, top: 0 }}>
      {fields.map((field) => (
        <div className="pv-key-field" key={field.key}>
          <label className="field-label" htmlFor={`keyIn-${field.key}`}>
            {field.label}
          </label>
          <input
            className="set-name-input"
            id={`keyIn-${field.key}`}
            type={field.secret ? "password" : "text"}
            autoComplete="off"
            placeholder={field.placeholder}
            value={values[field.key] ?? ""}
            onChange={(e) => setValues((current) => ({ ...current, [field.key]: e.target.value }))}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
        </div>
      ))}
      <div className="pv-key-note">Encrypted. Deleted when the run ends.</div>
      {zdr && <div className="pv-key-note">ZDR may not apply depending on your terms with this provider.</div>}
      <div className="pv-key-acts">
        <button className="btn" type="button" onClick={onClose}>
          <span className="btn-label">Cancel</span>
        </button>
        <button className="btn primary" type="button" disabled={!ready} onClick={save}>
          <span className="btn-label">Save</span>
        </button>
      </div>
    </div>
  );
};

const ProviderRow = ({
  provider,
  presets,
  selected,
  setSelected,
  hasKey,
  askKey,
}: {
  readonly provider: string;
  readonly presets: ReadonlyArray<Preset>;
  readonly selected: ReadonlySet<string>;
  readonly setSelected: (ids: ReadonlyArray<string>, on: boolean) => void;
  readonly hasKey: boolean;
  readonly askKey: (provider: string, anchor: HTMLElement, then: () => void) => void;
}) => {
  const side = useRef<HTMLDivElement>(null);
  const hosted = presets.some((p) => p.hosted);
  const on = presets.filter((p) => selected.has(p.id)).length;
  const all = on === presets.length;
  const state = on === 0 ? "" : all ? "is-on" : "is-part";
  const locked = !hosted && !hasKey;
  const pick = (ids: ReadonlyArray<string>, value: boolean) => {
    if (value && locked && side.current) askKey(provider, side.current, () => setSelected(ids, true));
    else setSelected(ids, value);
  };
  const toggleAll = () =>
    pick(
      presets.map((p) => p.id),
      !all,
    );
  return (
    <div className={`pv-row${locked ? " is-locked" : ""}`} data-p={provider}>
      {/* biome-ignore lint/a11y/useSemanticElements: the design's tri-state row checkbox is a button. */}
      <button
        className={`pv-check ${state}`}
        type="button"
        role="checkbox"
        aria-checked={all ? "true" : on ? "mixed" : "false"}
        aria-label={providerName(provider)}
        data-all={provider}
        onClick={toggleAll}
      >
        <Icon name="check" />
      </button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the row checkbox is the keyboard control for the same action. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: clicking the name toggles the provider, as in the design. */}
      <span className="pv-name" data-all={provider} onClick={toggleAll}>
        {providerName(provider)}
      </span>
      <div className="pv-modes">
        {presets.map((p) => (
          <button
            key={p.id}
            className={`nx-ichip pv-chip${selected.has(p.id) ? " is-on" : ""}`}
            type="button"
            aria-pressed={selected.has(p.id)}
            data-m={p.id}
            onClick={() => pick([p.id], !selected.has(p.id))}
          >
            <Icon name="check" className="pv-tick" />
            <span>{p.mode}</span>
            <span className="pv-cost">{modeCost(p)}</span>
          </button>
        ))}
      </div>
      <div className="pv-side" ref={side}>
        {hosted ? (
          perK(presets)
        ) : hasKey ? (
          <span className="pv-key-ok">
            <Icon name="check" />
            Key added
          </span>
        ) : (
          <button
            className="dl-act"
            type="button"
            data-key={provider}
            onClick={() =>
              side.current &&
              askKey(provider, side.current, () => {
                if (on === 0 && presets[0]) setSelected([presets[0].id], true);
              })
            }
          >
            Add key
          </button>
        )}
      </div>
    </div>
  );
};

/** One row per run, linking to its report; a running run shows its progress. */
const PreviousRuns = ({ presets }: { readonly presets: ReadonlyArray<Preset> }) => {
  const [runs, setRuns] = useState<ReadonlyArray<RunListItem> | null>(null);
  const [version, setVersion] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new version reloads the list.
  useEffect(() => {
    api.runs().then(setRuns, () => setRuns([]));
  }, [version]);
  useEffect(() => {
    if (!runs?.some((r) => r.status === "queued" || r.status === "running")) return;
    const timer = setTimeout(() => setVersion((v) => v + 1), 5000);
    return () => clearTimeout(timer);
  }, [runs]);
  const provider = (id: string) => {
    const p = presets.find((x) => x.id === id);
    return p ? shortName(p.provider) : id;
  };
  if (runs === null) return null;
  return (
    <section className="su-sec" aria-labelledby="runsTitle">
      <div>
        <div className="su-sec-title" id="runsTitle">
          Previous runs
        </div>
        <div className="su-sec-meta">{runs.length ? plural(runs.length, "run") : ""}</div>
      </div>
      <div className="su-fields">
        {runs.length === 0 ? (
          <div className="empty-state">
            <div className="es-title">No runs yet</div>
          </div>
        ) : (
          // biome-ignore lint/a11y/useSemanticElements: the design's data list is a grid of link rows.
          <div className="wf-table runs" role="list">
            <div className="thead" aria-hidden="true">
              <div>Run</div>
              <div>Providers</div>
              <div>Top score</div>
              <div>Date</div>
              <div />
            </div>
            {runs.map((r) => {
              const live = r.status === "queued" || r.status === "running";
              const title = r.title ?? "Untitled run";
              const providers = [...new Set(r.presetIds.map(provider))];
              const percent = r.pages === 0 ? 0 : Math.round((r.judged / r.pages) * 100);
              return (
                <Go
                  key={r.id}
                  className="trow"
                  role="listitem"
                  to={`/r/${r.shareId}`}
                  aria-label={`${title}, ${live ? "running" : r.top ? `top score ${provider(r.top.presetId)} ${r.top.meanScore.toFixed(1)}` : r.status}, ${runDate(r.createdAt)}`}
                >
                  <div className="run-n">
                    <span className="run-t">{title}</span>
                    <span className="run-m">
                      {plural(r.documents, "document")} · {plural(r.pages, "page")}
                    </span>
                  </div>
                  <div className="run-p">{providers.join(", ")}</div>
                  <div className="run-s">
                    {live ? (
                      <span className="run-live">
                        <span className="spin" />
                        {percent}%
                      </span>
                    ) : r.top ? (
                      <>
                        <span className="run-lead">{provider(r.top.presetId)}</span> {r.top.meanScore.toFixed(1)}
                      </>
                    ) : (
                      <span className="run-lead">{r.status === "failed" ? "Failed" : "–"}</span>
                    )}
                  </div>
                  <div className="run-d">{runDate(r.createdAt)}</div>
                  <div className="run-go">
                    <Icon name="chevron-right" />
                  </div>
                </Go>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

export const Landing = ({ zdr }: { readonly zdr: boolean }) => {
  const [presets, setPresets] = useState<ReadonlyArray<Preset>>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [keys, setKeys] = useState<Record<string, Record<string, string>>>({});
  const [uploads, setUploads] = useState<ReadonlyArray<Upload>>([]);
  const [filesOpen, setFilesOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [pending, setPending] = useState<{ readonly files: ReadonlyArray<File>; readonly sampleId?: string } | null>(null);
  const [keyMenu, setKeyMenu] = useState<{ provider: string; anchor: HTMLElement; then: () => void } | null>(null);
  const [over, setOver] = useState(false);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [loadingSample, setLoadingSample] = useState<string | null>(null);
  const [showOwnFlow, setShowOwnFlow] = useState(
    () =>
      typeof window !== "undefined" &&
      (window.location.hash === "#own-documents" || new URLSearchParams(window.location.search).get("own") === "1"),
  );
  useEffect(() => {
    if (!showOwnFlow) return;
    if (
      typeof window !== "undefined" &&
      (window.location.hash === "#own-documents" || new URLSearchParams(window.location.search).get("own") === "1")
    ) {
      requestAnimationFrame(() =>
        document.getElementById("own-documents")?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    }
  }, [showOwnFlow]);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadedPending = useRef(false);
  // Set by the sign-in link page: the files uploaded and presets chosen before sign-in.
  const [draft] = useState(() => JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "null") as Draft | null);
  const user = currentUser();

  useEffect(() => {
    sessionStorage.removeItem(DRAFT_KEY);
    if (draft === null) return;
    setShowOwnFlow(true);
    setUploads(
      draft.documents.map((d) => ({
        id: d.documentId,
        name: d.filename,
        format: d.format.toUpperCase(),
        documentId: d.documentId,
        pageCount: d.pageCount,
      })),
    );
  }, [draft]);

  useEffect(() => {
    api.presets().then(
      (all) => {
        setPresets(all);
        const restored = draft?.presetIds.filter((id) => all.some((p) => p.id === id)) ?? [];
        setSelected(new Set(restored.length > 0 ? restored : all.filter((p) => p.default).map((p) => p.id)));
      },
      (e: unknown) => setError(String(e)),
    );
  }, [draft]);

  const groups = useMemo(() => {
    const byProvider = new Map<string, Preset[]>();
    for (const p of presets) byProvider.set(p.provider, [...(byProvider.get(p.provider) ?? []), p]);
    const entries = [...byProvider.entries()].sort(([a], [b]) => providerRank(a) - providerRank(b));
    return {
      included: entries.filter(([, ps]) => ps.some((p) => p.hosted)),
      byok: entries.filter(([, ps]) => !ps.some((p) => p.hosted)),
    };
  }, [presets]);

  const choose = (ids: ReadonlyArray<string>, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const upload = (files: ReadonlyArray<File>, sampleId?: string) => {
    for (const file of files) {
      const format = (file.name.split(".").pop() ?? "").toUpperCase();
      const id = crypto.randomUUID();
      const patch = (next: Partial<Upload>) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...next } : x)));
      setUploads((u) => [...u, { id, name: file.name, format, ...(sampleId ? { sampleId } : {}) }]);
      countPages(file).then(async (localPages) => {
        if (localPages !== undefined && localPages > MAX_PAGES_PER_RUN) {
          patch({
            localPages,
            error: `${localPages.toLocaleString("en-US")} pages, over the ${MAX_PAGES_PER_RUN.toLocaleString("en-US")}-page limit`,
          });
          return;
        }
        patch(localPages === undefined ? { sent: 0 } : { localPages, sent: 0 });
        await api
          .upload(file, (sent) => patch({ sent }), zdr)
          .then(
            (r) => patch(r),
            (e: unknown) => patch({ error: e instanceof Error ? e.message : String(e) }),
          );
      });
    }
  };

  const expand = async (files: ReadonlyArray<File>) => {
    const out = await Promise.all(
      files.map(async (file) => {
        if (!isZip(file)) return [file];
        const id = crypto.randomUUID();
        setUploads((u) => [...u, { id, name: file.name, format: "ZIP", unzipping: true }]);
        const fail = (error: string) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, unzipping: false, error } : x)));
        try {
          const inside = await unzipDocuments(file);
          if (inside.length === 0) fail("no PDF, DOCX or PPTX files inside");
          else setUploads((u) => u.filter((x) => x.id !== id));
          return inside;
        } catch {
          fail("could not open this .zip");
          return [];
        }
      }),
    );
    return out.flat();
  };

  const addFiles = async (files: ReadonlyArray<File>, sampleId?: string) => {
    const list = await expand(files);
    if (list.length === 0) return;
    if (currentUser() === null) {
      uploadedPending.current = false;
      setPending({ files: list, ...(sampleId ? { sampleId } : {}) });
    } else upload(list, sampleId);
  };

  const add = async (files: FileList | null) => addFiles(Array.from(files ?? []));

  const addSample = async (sample: SampleDocument) => {
    if (loadingSample !== null) return;
    if (uploads.some((u) => u.sampleId === sample.id && u.error === undefined)) return;
    setLoadingSample(sample.id);
    setError(null);
    try {
      const response = await fetch(`/samples/${encodeURIComponent(sample.filename)}`);
      if (!response.ok) throw new Error(`Could not load sample (${response.status})`);
      const blob = await response.blob();
      const file = new File([blob], sample.filename, { type: "application/pdf" });
      setUploads((u) => u.filter((x) => x.sampleId === undefined));
      setSamplesOpen(false);
      await addFiles([file], sample.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingSample(null);
    }
  };

  const ready = uploads.filter((u) => u.documentId !== undefined);
  const reading = uploads.filter((u) => u.documentId === undefined && u.error === undefined).length;
  const failed = uploads.filter((u) => u.error !== undefined).length;
  const pages = uploads.reduce((n, u) => n + (u.error === undefined ? (u.pageCount ?? u.localPages ?? 0) : 0), 0);
  const chosen = presets.filter((p) => selected.has(p.id));
  const hasCreds = (provider: string) =>
    byokFields(provider).every((field) => field.optional || Boolean(keys[provider]?.[field.key]));
  const missingKey = chosen.some((p) => !p.hosted && !hasCreds(p.provider));
  const overLimit = pages > MAX_PAGES_PER_RUN;
  const namesKey = uploads
    .filter((u) => u.error === undefined)
    .map((u) => u.name)
    .join("\n");
  const [titleFor, setTitleFor] = useState<{ readonly key: string; readonly title: string | null }>();
  useEffect(() => {
    if (namesKey === "") return;
    let live = true;
    api.title(namesKey.split("\n")).then(
      ({ title }) => live && setTitleFor({ key: namesKey, title }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [namesKey]);
  const suggested = titleFor?.key === ready.map((u) => u.name).join("\n") ? (titleFor.title ?? undefined) : undefined;
  const title = suggested;

  const start = async () => {
    if (currentUser() === null) {
      setPending({ files: [] });
      return;
    }
    setStarting(true);
    setError(null);
    try {
      const credentials = Object.fromEntries(
        [...new Set(chosen.filter((p) => !p.hosted).map((p) => p.provider))].map((provider) => [provider, keys[provider] ?? {}]),
      );
      const { shareId } = await api.createRun({
        documentIds: ready.flatMap((u) => (u.documentId ? [u.documentId] : [])),
        title,
        presetIds: chosen.map((p) => p.id),
        credentials,
        zdr,
      });
      navigate(`/r/${shareId}`);
    } catch (e) {
      setError(String(e));
      setStarting(false);
    }
  };

  const askKey = (provider: string, anchor: HTMLElement, then: () => void) => setKeyMenu({ provider, anchor, then });
  const row = ([provider, ps]: [string, Preset[]]) => (
    <ProviderRow
      key={provider}
      provider={provider}
      presets={ps}
      selected={selected}
      setSelected={choose}
      hasKey={hasCreds(provider)}
      askKey={askKey}
    />
  );
  const plural = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
  const keyless = chosen.find((p) => !p.hosted && !hasCreds(p.provider));
  /* why Start is grey, or what the run holds once it can start */
  const status =
    reading > 0
      ? `Uploading ${ready.length} of ${ready.length + reading} files…`
      : ready.length === 0
        ? "Add documents to start"
        : chosen.length === 0
          ? "Pick at least one provider"
          : keyless
            ? `Add your ${keyless.provider} API key`
            : `${plural(ready.length, "document")} · ${plural(pages, "page")}`;
  const problem = overLimit
    ? `${pages.toLocaleString("en-US")} pages selected. The limit is ${MAX_PAGES_PER_RUN.toLocaleString("en-US")} per run.`
    : error;

  return (
    <Shell
      topbar={
        <>
          {zdr && (
            <div className="zdr-banner" role="status">
              <strong>ZDR mode</strong>
              <span>Documents and pages are deleted 24 hours after the run. Results stay.</span>
            </div>
          )}
          <SiteBar user={user} />
        </>
      }
      label="Home"
    >
      {pending && (
        <SignIn
          onEmail={async (email, turnstile) => {
            await auth.start(email, [...selected], turnstile);
            // A resend or a new address moves the files on the server; upload them only once.
            if (!uploadedPending.current) upload(pending.files, pending.sampleId);
            uploadedPending.current = true;
          }}
          onDone={() => setPending(null)}
          onCancel={() => setPending(null)}
        />
      )}
      {samplesOpen && (
        <SampleModal
          selectedIds={new Set(uploads.flatMap((u) => (u.error === undefined && u.sampleId ? [u.sampleId] : [])))}
          loadingId={loadingSample}
          onPick={addSample}
          onClose={() => setSamplesOpen(false)}
        />
      )}
      <div className="page su-page">
        <div className="su-head">
          <h1 className="su-hero">Vendor-agnostic comparison of document parsers.</h1>
          <p className="su-lede">
            Compare how leading document parsers and vision LLMs handle real PDFs, tables, and scans. Explore 2,000 pre-scored
            pages immediately, or upload your own documents for a blind, open-source evaluation.
          </p>
          <div className="su-actions">
            <Go className="btn" to="/methodology">
              <Icon name="book-open" />
              <span className="btn-label">Methodology</span>
            </Go>
            <a className="btn" href="https://github.com/reductoai/parsejudge" target="_blank" rel="noopener">
              <Icon name="github" />
              <span className="btn-label">GitHub</span>
            </a>
          </div>
        </div>

        <section className="su-why" aria-labelledby="whyTitle">
          <h2 className="su-why-title" id="whyTitle">
            Why the methodology matters
          </h2>
          <p className="su-why-lede">
            An open-source benchmark you can run on your own documents is the only way to truly compare how a parser will perform
            for your business.
          </p>
          <ul className="su-why-list">
            <li>
              <Icon name="check" />
              <span>Judge prompt and scoring code are public</span>
            </li>
            <li>
              <Icon name="check" />
              <span>Run it on your own documents to remove bias</span>
            </li>
            <li>
              <Icon name="check" />
              <span>Your API keys: your docs are never leaked</span>
            </li>
          </ul>
          <Go className="su-why-link" to="/methodology">
            Read the full methodology →
          </Go>
        </section>

        <section className="su-providers-bar" aria-label="Supported providers">
          <div className="su-providers-head">
            <span className="su-providers-label">Supported providers</span>
            <a
              className="su-missing-parser"
              href="mailto:srivibha@reducto.ai?subject=Request%20to%20add%20a%20parser%20to%20ParseJudge&body=Parser%20or%20model%20name%3A%0ADocs%20%2F%20API%20link%3A%0AAre%20you%20from%20the%20provider%20team%3F%20(yes%2Fno)%3A%0A"
            >
              Missing a provider? Request to add it →
            </a>
          </div>
          <div className="su-carousel">
            <div className="su-carousel-track">
              {[0, 1].map((dup) => (
                <div key={dup} className="su-carousel-group" aria-hidden={dup === 1 || undefined}>
                  {SUPPORTED_PROVIDERS.map((p) => (
                    <span key={`${dup}-${p.id}`} className="su-prov-item">
                      <span className="su-prov-mark">{p.mark}</span>
                      <span className="su-prov-name">{p.name}</span>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="su-paths" aria-label="Choose how to start">
          <div className="su-path-card is-own">
            <div className="su-path-head">
              <h2 className="su-path-title">See results on your own data</h2>
              <p className="su-path-desc">Upload PDFs, DOCX, or PPTX, pick providers, and run a blind evaluation.</p>
              <button
                className="su-path-cta is-secondary"
                type="button"
                onClick={() => {
                  setShowOwnFlow(true);
                  requestAnimationFrame(() =>
                    document.getElementById("own-documents")?.scrollIntoView({ behavior: "smooth", block: "start" }),
                  );
                }}
              >
                Begin →
              </button>
            </div>
            <div className="su-mini-ui is-own" aria-hidden="true">
              <div className="su-mini-drop">
                <div className="su-mini-drop-icon">↑</div>
                <div className="su-mini-drop-text">Drop PDF, DOCX, or PPTX</div>
                <div className="su-mini-files">
                  <span className="su-mini-file">Q3_10K_tables.pdf</span>
                  <span className="su-mini-file">claims_scan.pdf</span>
                </div>
              </div>
              <div className="su-mini-chips">
                {(
                  [
                    ["reducto", "Reducto"],
                    ["google", "Google"],
                    ["mistral", "Mistral"],
                    ["azure", "Azure"],
                  ] as const
                ).map(([pid, label]) => (
                  <span key={pid} className="su-mini-chip">
                    <ProviderMark provider={pid} size={13} />
                    <span>{label}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="su-path-card is-sample">
            <div className="su-path-head">
              <h2 className="su-path-title">See results on sample data</h2>
              <p className="su-path-desc">
                Explore 2,000 pre-scored pages across 22 models. Filter by industry and document type.
              </p>
              <Go className="su-path-cta is-primary" to="/parsearena">
                Explore results →
              </Go>
            </div>
            <div className="su-mini-ui is-sample" aria-hidden="true">
              <div className="su-mini-chart-head">
                <span className="su-mini-chart-t">Score vs. price</span>
                <span className="su-mini-chart-sub">2,000 pages · log scale</span>
              </div>
              <div className="su-mini-scatter">
                <svg viewBox="0 0 340 148" className="su-mini-scatter-svg" aria-hidden="true">
                  <rect x="28" y="8" width="144" height="58" rx="4" fill="rgba(22, 163, 74, 0.08)" />
                  <text x="34" y="21" fontSize="9" fontWeight="600" fill="#15803d">
                    Ideal
                  </text>
                  {[10, 9, 8, 7].map((v, idx) => {
                    const y = 10 + idx * 38;
                    return (
                      <g key={v}>
                        <line x1="28" x2="330" y1={y} y2={y} stroke={v === 7 ? "#d1d5db" : "#eceef2"} strokeWidth="1" />
                        <text
                          x="22"
                          y={y + 3}
                          fontSize="8.5"
                          fill="#6b7280"
                          textAnchor="end"
                          fontFamily="ui-monospace, monospace"
                        >
                          {v}
                        </text>
                      </g>
                    );
                  })}
                  {[
                    [46, "$1"],
                    [118, "$2"],
                    [214, "$5"],
                    [286, "$10"],
                  ].map(([x, lbl]) => (
                    <text
                      key={lbl as string}
                      x={x as number}
                      y="138"
                      fontSize="8.5"
                      fill="#6b7280"
                      textAnchor="middle"
                      fontFamily="ui-monospace, monospace"
                    >
                      {lbl}
                    </text>
                  ))}
                  {[
                    { id: "reducto-mini", cx: 46, cy: 63, color: "#7c3aed", logo: "/logos/reducto.svg", lx: 54, ly: 55 },
                    { id: "datalab", cx: 233, cy: 52, color: "#dc2626", logo: "/logos/datalab.png", lx: 211, ly: 44 },
                    { id: "reducto", cx: 286, cy: 48, color: "#5b0f5c", logo: "/logos/reducto.svg", lx: 294, ly: 40 },
                    { id: "google", cx: 286, cy: 65, color: "#0891b2", logo: "/logos/google.svg", lx: 294, ly: 57 },
                    { id: "mistral", cx: 192, cy: 76, color: "#d97706", logo: "/logos/mistral.svg", lx: 200, ly: 68 },
                    { id: "llamaparse", cx: 286, cy: 82, color: "#db2777", logo: "/logos/llamaparse.svg", lx: 294, ly: 74 },
                    { id: "azure", cx: 318, cy: 102, color: "#2563eb", logo: "/logos/azure.svg", lx: 294, ly: 94 },
                  ].map((pt) => (
                    <g key={pt.id}>
                      <circle cx={pt.cx} cy={pt.cy} r="4.2" fill={pt.color} />
                      <image href={pt.logo} x={pt.lx} y={pt.ly} width="15" height="15" />
                    </g>
                  ))}
                </svg>
              </div>
            </div>
          </div>
        </section>

        {(showOwnFlow || uploads.length > 0) && (
          <>
            <section className="su-sec" id="own-documents">
              <div>
                <div className="su-sec-title">Documents</div>
                <div className="su-sec-meta">
                  PDF, DOCX or PPTX, or a .zip of them. Up to {MAX_PAGES_PER_RUN.toLocaleString("en-US")} pages per run.
                  {zdr && " Deleted 24 hours after the run. Results stay."}
                </div>
              </div>
              <div className="su-fields">
                <div>
                  {
                    // biome-ignore lint/a11y/useSemanticElements: the design's dropzone is a bar containing interactive buttons.
                    <div
                      className={`dropzone dz-bar${over ? " over" : ""}`}
                      role="region"
                      aria-label="Document upload"
                      onDragOver={(e) => {
                        e.preventDefault();
                        setOver(true);
                      }}
                      onDragLeave={() => setOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setOver(false);
                        add(e.dataTransfer.files);
                      }}
                    >
                      <div className="dz-bar-left">
                        <Icon name="file-up" className="dz-icon" />
                        <span className="dz-copy">Drop documents here to compare parsers</span>
                      </div>
                      <div className="dz-bar-acts">
                        <button className="btn" type="button" onClick={() => fileInput.current?.click()}>
                          <span className="btn-label">Choose file</span>
                        </button>
                        <button className="btn" type="button" onClick={() => setSamplesOpen(true)}>
                          <span className="btn-label">Try a sample</span>
                        </button>
                      </div>
                    </div>
                  }
                  <input
                    ref={fileInput}
                    type="file"
                    multiple
                    hidden
                    accept=".pdf,.docx,.pptx,.zip"
                    onChange={(e) => add(e.target.files)}
                  />
                  {uploads.length > 0 && (
                    // biome-ignore lint/a11y/noStaticElementInteractions: more files can be dropped onto the list.
                    <div
                      className="set-files"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        add(e.dataTransfer.files);
                      }}
                    >
                      <div className="sf-head">
                        <button
                          className="sf-group"
                          type="button"
                          aria-expanded={filesOpen}
                          onClick={() => setFilesOpen(!filesOpen)}
                        >
                          <Icon name="files" />
                          <span className="sf-name">{plural(uploads.length, "document")}</span>
                          <span className="sf-meta">
                            {plural(pages, "page")}
                            {reading > 0 && ` · ${reading} reading`}
                            {failed > 0 && ` · ${failed} failed`}
                          </span>
                          <Icon name="chevron-down" className="sf-chev" />
                        </button>
                        <button
                          className="dl-act sf-clear"
                          type="button"
                          onClick={() => {
                            setUploads([]);
                            setFilesOpen(false);
                          }}
                        >
                          Clear all
                        </button>
                      </div>
                      {filesOpen && (
                        <div className="sf-chips">
                          {uploads.map((u) => (
                            <span key={u.id} className="sf-chip" title={u.error}>
                              <span className="sf-chip-n" style={u.error ? { color: "var(--carmine-600)" } : undefined}>
                                {u.name}
                                {u.error
                                  ? ` · ${u.error}`
                                  : u.documentId !== undefined
                                    ? ""
                                    : u.unzipping
                                      ? " · unzipping"
                                      : u.sent === undefined
                                        ? " · counting pages"
                                        : u.sent < 1
                                          ? ` · uploading ${Math.round(u.sent * 100)}%`
                                          : " · reading"}
                              </span>
                              <button
                                className="sf-x"
                                type="button"
                                aria-label={`Remove ${u.name}`}
                                onClick={() => setUploads((list) => list.filter((x) => x.id !== u.id))}
                              >
                                <Icon name="x" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>

            <section className="su-sec">
              <div>
                <div className="su-sec-title">Providers</div>
                <div className="su-sec-meta">Price per 1,000 pages.</div>
                <a
                  className="su-missing-parser"
                  href="mailto:srivibha@reducto.ai?subject=Request%20to%20add%20a%20parser%20to%20ParseJudge&body=Parser%20or%20model%20name%3A%0ADocs%20%2F%20API%20link%3A%0AAre%20you%20from%20the%20provider%20team%3F%20(yes%2Fno)%3A%0A"
                >
                  Missing a parser? Request to add it →
                </a>
              </div>
              <div className="su-fields" id="providers">
                <div className="pv-group">
                  <div className="mg-label">Included</div>
                  <div className="pv-list">{groups.included.map(row)}</div>
                </div>
                <div className="pv-group">
                  <div className="mg-label">Your API key</div>
                  <div className="pv-list">{groups.byok.map(row)}</div>
                </div>
              </div>
            </section>

            <section className="su-sec su-run" aria-label="Run summary">
              <div />
              <div className="su-run-in">
                <span className="su-note">
                  {reading > 0 && <span className="spin" />}
                  {status}
                </span>
                <span className="sp" />
                {problem && <span className="su-run-err">{problem}</span>}
                <button
                  className="btn primary"
                  type="button"
                  disabled={starting || ready.length === 0 || reading > 0 || chosen.length === 0 || missingKey || overLimit}
                  onClick={start}
                >
                  <span className="btn-label">Start evaluation</span>
                  <Icon name="arrow-right" />
                </button>
              </div>
            </section>
          </>
        )}

        {user && <PreviousRuns presets={presets} />}
        <SiteFoot />
      </div>
      {keyMenu && (
        <KeyMenu
          key={keyMenu.provider}
          provider={keyMenu.provider}
          anchor={keyMenu.anchor}
          initial={keys[keyMenu.provider]}
          zdr={zdr}
          onClose={() => setKeyMenu(null)}
          onSave={(creds) => {
            setKeys((k) => ({ ...k, [keyMenu.provider]: creds }));
            keyMenu.then();
            setKeyMenu(null);
          }}
        />
      )}
    </Shell>
  );
};
