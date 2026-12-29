/** Build-time entry: renders the static pages to HTML so crawlers and link previews see real content and per-page tags. */
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { ESOTERIC_DOCUMENTS, getFeaturedDocument } from "./esoteric/catalog.ts";
import { Faq } from "./Faq.tsx";
import { FAQS } from "./faq.ts";
import { Landing } from "./Landing.tsx";
import { Legal } from "./Legal.tsx";
import { Methodology } from "./Methodology.tsx";
import { PAGES, type PageKey, SITE_NAME, SITE_URL } from "./seo.ts";

/** ParseBench-2 loads its examples from data.json in the browser, so only its head is prerendered. */
const BODIES: Partial<Record<PageKey, () => ReactNode>> = {
  landing: () => <Landing zdr={false} />,
  methodology: () => <Methodology />,
  faq: () => <Faq />,
  terms: () => <Legal doc="terms" />,
  privacy: () => <Legal doc="privacy" />,
};

const url = (path: string) => (path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`);

const structuredData = (key: PageKey): ReadonlyArray<object> => {
  const page = PAGES[key];
  if (key === "landing")
    return [
      { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: url("/") },
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: SITE_NAME,
        url: url("/"),
        description: page.description,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Web",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        license: "https://www.apache.org/licenses/LICENSE-2.0",
        sameAs: ["https://github.com/reductoai/parsejudge"],
      },
    ];
  if (key === "methodology")
    return [
      {
        "@context": "https://schema.org",
        "@type": "TechArticle",
        headline: "How ParseJudge scores document parsers",
        description: page.description,
        url: url(page.path),
      },
    ];
  if (key === "faq")
    return [
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: FAQS.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a.join("\n\n") },
        })),
      },
    ];
  return [];
};

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const replace = (html: string, pattern: RegExp, value: string) => {
  if (!pattern.test(html)) throw new Error(`index.html has no match for ${pattern}`);
  return html.replace(pattern, () => value);
};

const meta = (html: string, attr: "name" | "property", key: string, content: string) =>
  replace(
    html,
    new RegExp(`<meta ${attr}="${key}" content="[^"]*" />`),
    `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`,
  );

/** Components read these browser globals while rendering; give them a page-shaped stand-in. */
const browserGlobals = (path: string) =>
  Object.assign(globalThis, {
    location: new URL(path, SITE_URL),
    sessionStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
  });

const renderMetaHtml = (
  template: string,
  opts: {
    readonly path: string;
    readonly title: string;
    readonly description: string;
    readonly image?: string | undefined;
    readonly body?: ReactNode | null;
    readonly json?: ReadonlyArray<string>;
  },
) => {
  let html = replace(template, /<title>[^<]*<\/title>/, `<title>${escapeHtml(opts.title)}</title>`);
  html = meta(html, "name", "description", opts.description);
  html = meta(html, "property", "og:title", opts.title);
  html = meta(html, "property", "og:description", opts.description);
  html = meta(html, "property", "og:url", url(opts.path));
  if (opts.image) {
    html = meta(html, "property", "og:image", url(opts.image));
    html = meta(html, "name", "twitter:image", url(opts.image));
  }
  html = meta(html, "name", "twitter:title", opts.title);
  html = meta(html, "name", "twitter:description", opts.description);
  const extra = opts.json?.length ? `\n    ${opts.json.join("\n    ")}` : "";
  html = replace(html, /<\/head>/, `<link rel="canonical" href="${url(opts.path)}" />${extra}\n  </head>`);
  return replace(
    html,
    /<div id="root"><\/div>/,
    `<div id="root" data-path="${opts.path}">${opts.body ? renderToString(opts.body) : ""}</div>`,
  );
};

const renderPage = (template: string, key: PageKey) => {
  const { path, title, description } = PAGES[key];
  browserGlobals(path);
  const body = BODIES[key]?.() ?? null;
  const json = structuredData(key).map(
    (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`,
  );
  const image = key === "esoteric" ? getFeaturedDocument().previewImage : undefined;
  return renderMetaHtml(template, { path, title, description, image, body, json });
};

/** One HTML file per page: `/` is index.html, `/faq` is faq.html (Workers assets serve it without a redirect). */
export const render = (template: string) => [
  ...(Object.keys(PAGES) as Array<PageKey>).map((key) => ({
    file: PAGES[key].path === "/" ? "index.html" : `${PAGES[key].path.slice(1)}.html`,
    html: renderPage(template, key),
  })),
  ...ESOTERIC_DOCUMENTS.map((doc) => ({
    file: `parsearena/esoteric/${doc.id}.html`,
    html: renderMetaHtml(template, {
      path: `/parsearena/esoteric/${doc.id}`,
      title: `${doc.title} (${doc.year}) · Esoteric PDFs · ParseJudge`,
      description: doc.cardDescription,
      image: doc.previewImage,
    }),
  })),
];

export const sitemap = () =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...Object.values(PAGES).map((p) => `  <url><loc>${url(p.path)}</loc></url>`),
    ...ESOTERIC_DOCUMENTS.map((d) => `  <url><loc>${url(`/parsearena/esoteric/${d.id}`)}</loc></url>`),
    "</urlset>",
    "",
  ].join("\n");
