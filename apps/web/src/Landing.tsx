import { useEffect, useMemo, useRef, useState } from "react";
import { api, auth, currentUser, DRAFT_KEY, type Draft, type Preset, type RunListItem } from "./api.ts";
import { Icon } from "./ax/Icon.tsx";
import { Go, Shell, SiteBar, SiteFoot } from "./Nav.tsx";
import { BYOK_KEY, providerName, providerRank, shortName } from "./names.ts";
import { navigate } from "./router.ts";
import { SignIn } from "./SignIn.tsx";
import "./landing-paths.css";

const SUPPORTED_PROVIDERS: ReadonlyArray<{
  readonly id: string;
  readonly name: string;
  readonly mark: React.ReactNode;
}> = [
  {
    id: "reducto",
    name: "Reducto",
    mark: (
      <svg viewBox="0 0 400 400" fill="none" aria-hidden="true">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M85.3434 70.7805H314.657V240.307L226.44 329.219H85.3434V70.7805ZM107.796 93.2319H292.205V204.487H206.493V306.767H107.801L107.796 93.2319Z"
          fill="#5B0F5C"
        />
      </svg>
    ),
  },
  {
    id: "google",
    name: "Google",
    mark: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.5Z"
          fill="#4285F4"
        />
        <path
          d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10.22 10.22 0 0 0 12 22Z"
          fill="#34A853"
        />
        <path
          d="M6.28 13.74A6.14 6.14 0 0 1 5.96 12c0-.61.11-1.2.32-1.74V7.62H2.87A10.22 10.22 0 0 0 1.8 12c0 1.65.4 3.21 1.07 4.38l3.41-2.64Z"
          fill="#FBBC05"
        />
        <path
          d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.76 2 12 2A10.22 10.22 0 0 0 2.87 7.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05Z"
          fill="#EA4335"
        />
      </svg>
    ),
  },
  {
    id: "azure",
    name: "Azure",
    mark: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="9.2" height="9.2" fill="#F25022" />
        <rect x="12.8" y="2" width="9.2" height="9.2" fill="#7FBA00" />
        <rect x="2" y="12.8" width="9.2" height="9.2" fill="#00A4EF" />
        <rect x="12.8" y="12.8" width="9.2" height="9.2" fill="#FFB900" />
      </svg>
    ),
  },
  {
    id: "aws",
    name: "AWS Textract",
    mark: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 15.5c4.5 3.1 10.7 3.1 15.3.2" stroke="#FF9900" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M17.2 14.5l2.7.5-.7 2.6" stroke="#FF9900" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M7.5 11.5V6.8l4.5-2.2 4.5 2.2v4.7" stroke="#232F3E" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M7.5 6.8l4.5 2.2 4.5-2.2" stroke="#232F3E" strokeWidth="1.6" />
      </svg>
    ),
  },
  {
    id: "openai",
    name: "OpenAI",
    mark: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" stroke="#111827" strokeWidth="1.8" />
        <path d="M12 3.5v17M4.6 7.8l14.8 8.4M19.4 7.8L4.6 16.2" stroke="#111827" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="12" cy="12" r="2.6" fill="#fff" stroke="#111827" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    id: "mistral",
    name: "Mistral",
    mark: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3" y="4" width="3.5" height="3.2" fill="#FFD800" />
        <rect x="17.5" y="4" width="3.5" height="3.2" fill="#FFD800" />
        <rect x="3" y="7.8" width="7" height="3.2" fill="#FFAF00" />
        <rect x="14" y="7.8" width="7" height="3.2" fill="#FFAF00" />
        <rect x="3" y="11.6" width="18" height="3.2" fill="#FF8205" />
        <rect x="3" y="15.4" width="3.5" height="3.2" fill="#FA500F" />
        <rect x="10.25" y="15.4" width="3.5" height="3.2" fill="#FA500F" />
        <rect x="17.5" y="15.4" width="3.5" height="3.2" fill="#FA500F" />
      </svg>
    ),
  },
  {
    id: "llamaparse",
    name: "LlamaParse",
    mark: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#18181B" />
        <path
          d="M8.5 17V9.5c0-1.2.9-2.2 2-2.2h1.2l1.1-2.1 1.4 2.1h1.3c1.1 0 2 .9 2 2V17"
          stroke="#C084FC"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="11" cy="11.5" r="1" fill="#F472B6" />
        <circle cx="14.5" cy="11.5" r="1" fill="#60A5FA" />
      </svg>
    ),
  },
  {
    id: "databricks",
    name: "Databricks",
    mark: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3L3 8l9 5 9-5-9-5Z" stroke="#FF3621" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M3 12.2l9 5 9-5" stroke="#FF3621" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M3 16.4l9 5 9-5" stroke="#FF3621" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: "datalab",
    name: "Datalab",
    mark: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M9.5 4h5M10.5 4v5.2L5.5 18.5a1.5 1.5 0 0 0 1.3 2.2h10.4a1.5 1.5 0 0 0 1.3-2.2l-5-9.3V4"
          stroke="#111827"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M7.6 15.5h8.8" stroke="#111827" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    id: "extend",
    name: "Extend",
    mark: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3.5L4.5 7.8v8.4L12 20.5l7.5-4.3V7.8L12 3.5Z" stroke="#111827" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M4.5 12h15" stroke="#111827" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    id: "cohere",
    name: "Cohere",
    mark: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3" y="6" width="12" height="5.5" rx="2.75" fill="#39594D" />
        <rect x="9" y="12.5" width="12" height="5.5" rx="2.75" fill="#D18EE2" />
        <circle cx="18.5" cy="8.75" r="2.75" fill="#FF7759" />
      </svg>
    ),
  },
];

const MAX_PAGES_PER_RUN = 1000;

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
const modeCost = (p: Preset) => `$${price(p.listPriceUsdPerPage * 1000)}`;
const perK = (presets: ReadonlyArray<Preset>) => {
  const prices = presets.map((p) => p.listPriceUsdPerPage * 1000);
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
  onSave,
  onClose,
  zdr,
}: {
  readonly provider: string;
  readonly anchor: HTMLElement;
  readonly zdr: boolean;
  readonly onSave: (key: string) => void;
  readonly onClose: () => void;
}) => {
  const menu = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState("");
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
  const save = () => value.trim() && onSave(value.trim());
  return (
    <div ref={menu} className="fb-menu pv-key-menu" style={at ? { left: at.left, top: at.top } : { left: -9999, top: 0 }}>
      <label className="field-label" htmlFor="keyIn">
        {providerName(provider)} API key
      </label>
      <input
        className="set-name-input"
        id="keyIn"
        type="password"
        autoComplete="off"
        placeholder="Paste key"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && save()}
      />
      <div className="pv-key-note">Encrypted. Deleted when the run ends.</div>
      {zdr && <div className="pv-key-note">ZDR may not apply depending on your terms with this provider.</div>}
      <div className="pv-key-acts">
        <button className="btn" type="button" onClick={onClose}>
          <span className="btn-label">Cancel</span>
        </button>
        <button className="btn primary" type="button" disabled={!value.trim()} onClick={save}>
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
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [uploads, setUploads] = useState<ReadonlyArray<Upload>>([]);
  const [filesOpen, setFilesOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [pending, setPending] = useState<ReadonlyArray<File> | null>(null);
  const [keyMenu, setKeyMenu] = useState<{ provider: string; anchor: HTMLElement; then: () => void } | null>(null);
  const [over, setOver] = useState(false);
  const [showOwnFlow, setShowOwnFlow] = useState(false);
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

  const upload = (files: ReadonlyArray<File>) => {
    for (const file of files) {
      const format = (file.name.split(".").pop() ?? "").toUpperCase();
      const id = crypto.randomUUID();
      const patch = (next: Partial<Upload>) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...next } : x)));
      setUploads((u) => [...u, { id, name: file.name, format }]);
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

  const add = async (files: FileList | null) => {
    const list = await expand(Array.from(files ?? []));
    if (list.length === 0) return;
    if (currentUser() === null) {
      uploadedPending.current = false;
      setPending(list);
    } else upload(list);
  };

  const ready = uploads.filter((u) => u.documentId !== undefined);
  const reading = uploads.filter((u) => u.documentId === undefined && u.error === undefined).length;
  const failed = uploads.filter((u) => u.error !== undefined).length;
  const pages = uploads.reduce((n, u) => n + (u.error === undefined ? (u.pageCount ?? u.localPages ?? 0) : 0), 0);
  const chosen = presets.filter((p) => selected.has(p.id));
  const missingKey = chosen.some((p) => !p.hosted && !keys[p.provider]);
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
      setPending([]);
      return;
    }
    setStarting(true);
    setError(null);
    try {
      const credentials = Object.fromEntries(
        [...new Set(chosen.filter((p) => !p.hosted).map((p) => p.provider))].map((provider) => [
          provider,
          { [BYOK_KEY[provider] ?? "API_KEY"]: keys[provider] ?? "" },
        ]),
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
      hasKey={Boolean(keys[provider])}
      askKey={askKey}
    />
  );
  const plural = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
  const keyless = chosen.find((p) => !p.hosted && !keys[p.provider]);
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
            if (!uploadedPending.current) upload(pending);
            uploadedPending.current = true;
          }}
          onDone={() => setPending(null)}
          onCancel={() => setPending(null)}
        />
      )}
      <div className="page su-page">
        <div className="su-head">
          <h1 className="su-hero">Vendor-agnostic comparison of document parsers.</h1>
          <p className="su-lede">
            ParseJudge was built because most parsing benchmarks are biased to the vendor that made them. This one you can verify.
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
            <div className="su-path-bg is-own" aria-hidden="true">
              <div className="su-bg-doc-grid">
                <div className="su-bg-doc-sheet">
                  <span className="su-bg-line w70" />
                  <span className="su-bg-line w90" />
                  <span className="su-bg-line w55" />
                  <span className="su-bg-box" />
                  <span className="su-bg-line w80" />
                </div>
                <div className="su-bg-doc-sheet">
                  <span className="su-bg-line w60" />
                  <span className="su-bg-line w85" />
                  <span className="su-bg-line w75" />
                  <span className="su-bg-line w45" />
                  <span className="su-bg-line w90" />
                </div>
              </div>
            </div>
            <div className="su-path-content">
              <h2 className="su-path-title">See results on your own data</h2>
              <p className="su-path-desc">Upload PDFs, DOCX, or PPTX, pick providers, and run a blind evaluation.</p>
              <button
                className="btn su-path-btn"
                type="button"
                onClick={() => {
                  setShowOwnFlow(true);
                  requestAnimationFrame(() =>
                    document.getElementById("own-documents")?.scrollIntoView({ behavior: "smooth", block: "start" }),
                  );
                }}
              >
                <span className="btn-label">Begin</span>
              </button>
            </div>
          </div>

          <div className="su-path-card is-sample">
            <div className="su-path-bg is-sample" aria-hidden="true">
              <div className="su-bg-lb">
                <div className="su-bg-lb-head">Leaderboard</div>
                {[
                  ["1", "Gemini 4 Hydrogen", "9.37", 94],
                  ["2", "Gemini 3.8 Flash", "9.04", 90],
                  ["3", "Reducto r-1", "8.97", 89],
                  ["4", "GPT-6 Sol", "8.91", 88],
                  ["5", "Datalab Accurate", "8.87", 87],
                  ["6", "Reducto r-1 mini", "8.60", 84],
                ].map(([rk, name, sc, w]) => (
                  <div key={rk} className="su-bg-lb-row">
                    <span>{rk}</span>
                    <span>{name}</span>
                    <span className="su-bg-lb-bar">
                      <i style={{ width: `${w}%` }} />
                    </span>
                    <span>{sc}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="su-path-content">
              <h2 className="su-path-title">See results on sample data</h2>
              <p className="su-path-desc">
                Explore 2,000 pre-scored pages across 14 models. Filter by industry and document type.
              </p>
              <Go className="btn su-path-btn" to="/parsearena">
                <span className="btn-label">Begin</span>
              </Go>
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
                    // biome-ignore lint/a11y/useSemanticElements: the design's dropzone is a div with the button role.
                    <div
                      className={`dropzone${over ? " over" : ""}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => fileInput.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          fileInput.current?.click();
                        }
                      }}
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
                      Drop files here<span className="dz-hint">or click to browse</span>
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
          provider={keyMenu.provider}
          anchor={keyMenu.anchor}
          zdr={zdr}
          onClose={() => setKeyMenu(null)}
          onSave={(key) => {
            setKeys((k) => ({ ...k, [keyMenu.provider]: key }));
            keyMenu.then();
            setKeyMenu(null);
          }}
        />
      )}
    </Shell>
  );
};
