import type { JudgedError, PageDetail, Preset, Run } from "./api.ts";

/** The saved 2,000-page sample comparison, shaped as a run so the page viewer can show its inspectable pages. */
export const SAMPLE_BASE = "/parsearena";
/** Matches the viewer's saved pair for this run, so a link from the sample comparison opens on that pair. */
export const SAMPLE_PAIR_KEY = "parsejudge.pair.parsearena";

interface SampleOutput {
  readonly ok: boolean;
  readonly markdown: string;
  readonly error: string | null;
  readonly reasoning?: string | null;
  readonly errors?: ReadonlyArray<JudgedError>;
}

interface SamplePage {
  readonly id: string;
  readonly subsetLabel: string;
  readonly industryLabel: string;
  readonly image: string;
  readonly scores: Readonly<Record<string, number | null>>;
  readonly outputs: Readonly<Record<string, SampleOutput>>;
}

interface SampleSummary {
  readonly samples: number;
  readonly judge: { readonly model: string; readonly version?: string | null };
  readonly models: ReadonlyArray<{ readonly id: string; readonly label: string; readonly listPricePer1k: number | null }>;
}

export const sampleCard = <M extends { id: string; label: string; provider: string }>(
  summary: { models: readonly M[] },
  page: SamplePage,
) => {
  const models = summary.models.filter(({ id }) => page.outputs[id] !== undefined);
  const scores = models.map(({ id }) => page.scores[id]).filter((v): v is number => typeof v === "number");
  const low = Math.min(...scores);
  const high = Math.max(...scores);
  const range = low === high ? low.toFixed(1) : `${low.toFixed(1)}–${high.toFixed(1)}`;
  const topScores = [...new Set(scores)]
    .sort((a, b) => b - a)
    .slice(0, 3)
    .map((score) => {
      const tied = models.filter((m) => page.scores[m.id] === score).sort((a, b) => a.label.localeCompare(b.label, "en"));
      const shown = tied.slice(0, 2);
      const reducto = tied.find((m) => m.provider === "Reducto");
      if (reducto && !shown.includes(reducto)) shown[1] = reducto;
      return { score, shown, more: tied.length - shown.length };
    });
  return {
    topScores,
    modelCount: models.length,
    scoreRange: scores.length ? `${range} / 10` : "Not scored",
    href: `${SAMPLE_BASE}/p/${page.id}?view=all`,
  };
};

export interface SampleRun {
  readonly run: Run;
  readonly presets: ReadonlyArray<Preset>;
  readonly pages: ReadonlyMap<string, PageDetail>;
}

export const getSampleData = <T>(url: string) =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json() as Promise<T>;
  });

let cached: Promise<SampleRun> | null = null;

export const loadSampleRun = (): Promise<SampleRun> => {
  cached ??= Promise.all([
    getSampleData<SampleSummary>("/parsearena-data/summary.json"),
    getSampleData<ReadonlyArray<SamplePage>>("/parsearena-data/samples.json"),
  ]).then(([summary, samples]) => {
    const models = summary.models.filter((m) => samples.some((s) => s.outputs[m.id] !== undefined));
    const high = (out: SampleOutput | undefined) => (out?.errors ?? []).filter((e) => e.severity === "high").length;
    const run: Run = {
      id: "parsearena",
      shareId: "parsearena",
      title: "Sample document comparison",
      status: "completed",
      presetIds: models.map((m) => m.id),
      judgeVersion: summary.judge.version ?? "",
      judgeModel: summary.judge.model,
      documents: samples.map((s) => ({
        id: s.id,
        filename: `${s.subsetLabel} · ${s.industryLabel} · ${s.id}`,
        format: "pdf",
        pages: [{ id: s.id, index: 0, imageUrl: s.image, note: null }],
      })),
      scores: samples.flatMap((s) =>
        models.flatMap((m) => {
          const out = s.outputs[m.id];
          if (out === undefined) return [];
          const score = s.scores[m.id] ?? null;
          return [
            {
              pageId: s.id,
              presetId: m.id,
              status: out.ok ? "succeeded" : "failed",
              score,
              high: high(out),
            },
          ];
        }),
      ),
      summary: {
        presets: models.map((m) => ({
          presetId: m.id,
          label: m.label,
          pages: samples.length,
          failedPages: samples.filter((s) => s.outputs[m.id]?.ok === false).length,
          meanScore: null,
          medianScore: null,
          highSeverityRate: null,
          highSeverityInterval: null,
          listPriceUsdPerPage: m.listPricePer1k === null ? null : m.listPricePer1k / 1000,
          observedCostUsdPerPage: null,
          latencyMsMean: null,
          latencyMsP50: null,
          latencyMsP95: null,
        })),
        headToHead: [],
        tradeoff: [],
      },
      error: null,
      createdAt: 0,
      completedAt: 0,
      dataDeletedAt: null,
      visibility: "link",
      shareContent: true,
      documentCount: samples.length,
      pageCount: samples.length,
      owned: false,
    };
    const presets: ReadonlyArray<Preset> = models.map((m) => ({
      id: m.id,
      provider: m.label,
      label: m.label,
      mode: m.label,
      listPriceUsdPerPage: m.listPricePer1k === null ? null : m.listPricePer1k / 1000,
      hosted: false,
      default: false,
    }));
    const pages = new Map(
      samples.map((s): [string, PageDetail] => [
        s.id,
        {
          pageId: s.id,
          imageUrl: s.image,
          parses: models.flatMap((m) => {
            const out = s.outputs[m.id];
            if (out === undefined) return [];
            return [
              {
                presetId: m.id,
                status: out.ok ? "succeeded" : "failed",
                latencyMs: null,
                queueMs: null,
                markdown: out.ok ? out.markdown : null,
                error: out.ok ? null : (out.error ?? "Parse failed."),
                warning: null,
                score: s.scores[m.id] ?? null,
                reasoning: out.reasoning ?? null,
                errors: out.errors ?? null,
              },
            ];
          }),
        },
      ]),
    );
    return { run, presets, pages };
  });
  return cached;
};
