// @ts-check
import { readdirSync, readFileSync } from 'node:fs';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

// Fecha de última modificación de cada artículo (updatedDate o pubDate) para el <lastmod> del sitemap.
const postDir = new URL('./src/content/blog/', import.meta.url);
const lastmod = new Map(
  readdirSync(postDir)
    .filter((f) => /\.mdx?$/.test(f))
    .map((f) => {
      const fm = readFileSync(new URL(f, postDir), 'utf8').split('---')[1] ?? '';
      const date = (key) => fm.match(new RegExp(`^${key}:\\s*["']?([^"'\\n]+)`, 'm'))?.[1];
      return [`/blog/${f.replace(/\.mdx?$/, '')}/`, new Date(date('updatedDate') ?? date('pubDate') ?? Date.now())];
    }),
);

// Etiquetas con un solo artículo: su página es casi un duplicado del artículo, así que no va al
// sitemap y lleva noindex (ver src/pages/etiquetas/[tag].astro). Misma normalización que tagSlug().
const slug = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const tagCount = new Map();
for (const f of readdirSync(postDir).filter((f) => /\.mdx?$/.test(f))) {
  const fm = readFileSync(new URL(f, postDir), 'utf8').split('---')[1] ?? '';
  if (/^draft:\s*true/m.test(fm)) continue;
  const tags = fm.match(/^tags:\s*\[(.*)\]/m)?.[1].match(/"([^"]+)"/g) ?? [];
  tags.forEach((t) => tagCount.set(slug(t.slice(1, -1)), (tagCount.get(slug(t.slice(1, -1))) ?? 0) + 1));
}
const thinTag = (path) => {
  const m = path.match(/^\/etiquetas\/([^/]+)\/$/);
  return m ? (tagCount.get(m[1]) ?? 0) < 2 : false;
};

export default defineConfig({
  site: 'https://blog.jelopez.link',
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !page.includes('/404') && !thinTag(new URL(page).pathname),
      serialize(item) {
        const date = lastmod.get(new URL(item.url).pathname);
        if (date && !isNaN(date.valueOf())) item.lastmod = date.toISOString();
        return item;
      },
    }),
  ],
  markdown: {
    shikiConfig: { themes: { light: 'github-light', dark: 'github-dark-dimmed' }, wrap: false },
  },
  // Scripts siempre como fichero externo: la CSP de public/_headers no permite scripts inline.
  vite: { build: { assetsInlineLimit: 0 } },
});
