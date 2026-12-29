// Writes the prerendered pages and sitemap into dist/, from the SSR bundle of src/prerender.tsx.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dist = new URL("../dist/", import.meta.url);
const ssr = new URL("../dist-ssr/", import.meta.url);
const { render, sitemap } = await import(new URL("prerender.js", ssr).href);
const template = await readFile(new URL("index.html", dist), "utf8");
for (const { file, html } of render(template)) {
  const out = new URL(file, dist);
  await mkdir(dirname(fileURLToPath(out)), { recursive: true });
  await writeFile(out, html);
}
await writeFile(new URL("sitemap.xml", dist), sitemap());
await rm(ssr, { recursive: true, force: true });
