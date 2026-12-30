import type { APIRoute } from 'astro';
import { SITE, SITE_DESCRIPTION, SITE_TITLE } from '../consts';
import { getPosts } from '../utils';

// Índice en Markdown para asistentes de IA y buscadores que lo lean (https://llmstxt.org).
export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const line = (p: (typeof posts)[number]) => `- [${p.data.title}](${SITE.url}/blog/${p.id}/): ${p.data.description}`;
  const series = posts
    .filter((p) => p.data.series)
    .sort((a, b) => (a.data.seriesOrder ?? 99) - (b.data.seriesOrder ?? 99));
  const others = posts.filter((p) => !p.data.series);
  const body = `# ${SITE_TITLE}

> ${SITE_DESCRIPTION}

Blog personal de ${SITE.author}, administrador de sistemas y redes en Albacete (España). Escrito en español. Cada artículo cuenta una pieza real de su homelab con Proxmox VE, sin datos internos (IP, puertos o nombres de servicios privados). Portafolio y CV: ${SITE.web}

## Serie «El homelab desde cero», en orden

${series.map(line).join('\n')}

## Otros artículos

${others.map(line).join('\n')}

## Más

- [Sobre el autor](${SITE.url}/about/)
- [Todos los temas](${SITE.url}/etiquetas/)
- [RSS](${SITE.url}/rss.xml)
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
