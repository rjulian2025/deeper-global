import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const origin = 'https://www.deeper.global';
const xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
const ns = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

// Curated editorial watchlist, not a claim of ranking priority. A page can
// belong to only one collection. Explicit clinical review takes precedence.
const watchlist = new Set([
  'how-do-i-know-if-i-might-be-depressed',
  'can-low-self-esteem-affect-relationships',
  'how-do-i-manage-adhd-burnout',
  'how-do-i-tell-my-children-about-our-divorce',
  'tell-my-partner-i-feel-disconnected',
  'should-i-use-ai-to-analyze-my-partners-texts',
  'how-can-couples-rebuild-trust-after-lying',
]);

function collection(path, article) {
  const answer = path.match(/^\/answers\/([^/]+)\/$/);
  if (answer) {
    if (article?.reviewedBy) return 'answers-reviewed';
    return watchlist.has(answer[1]) ? 'answers-priority' : 'answers-general';
  }
  if (path.startsWith('/answers/')) return 'library';
  if (path.startsWith('/reviewers/')) return 'reviewers';
  if (path.startsWith('/modalities/')) return 'modalities';
  if (/^\/(topics|themes|adhd|anxiety|ai-mental-health)\//.test(path)) return 'topics';
  return 'site';
}

// Read the same Article dates as the public page. Do not stamp the whole
// library when rebuilding, and omit the hint if dates cannot be trusted.
function modifiedDate(article, now) {
  const value = article?.dateModified;
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d(?:T|$)/.test(value)) return '';
  const time = Date.parse(value);
  const day = value.slice(0, 10);
  if (!Number.isFinite(time) || time > now || new Date(day).toISOString().slice(0, 10) !== day) return '';
  if (article.datePublished && time < Date.parse(article.datePublished)) return '';
  return day;
}

function articleFor(html) {
  for (const match of html.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const data = JSON.parse(match[1]);
    const nodes = Array.isArray(data) ? data : data['@graph'] ?? [data];
    const article = nodes.find(node => node['@type'] === 'Article');
    if (article) return article;
  }
}

function locs(content) {
  return Array.from(content.matchAll(/<loc>([^<]+)<\/loc>/g), match => match[1].trim());
}

// Read Astro's filtered numeric shards, never the filesystem inventory.
// Keep the originals for consumers of the old sitemap-0.xml endpoint.
// Only the new, non-overlapping shards appear in the submitted index.
export function segmentSitemap(outDir, now = Date.now()) {
  const index = join(outDir, 'sitemap-index.xml');
  const files = locs(readFileSync(index, 'utf8'));
  if (!files.length) throw new Error('No sitemap shards found');
  const seen = new Set();
  const groups = new Map();
  for (const file of files) {
    const url = new URL(file);
    if (url.origin !== origin || !/^\/sitemap-\d+\.xml$/.test(url.pathname)) {
      throw new Error('Unexpected Astro sitemap shard: ' + file);
    }
    const content = readFileSync(join(outDir, url.pathname), 'utf8');
    const locations = locs(content);
    if (!locations.length || locations.length !== (content.match(/<url>/g) || []).length) {
      throw new Error('Malformed sitemap: ' + file);
    }
    for (const loc of locations) {
      const page = new URL(loc);
      if (page.origin !== origin || page.search || page.hash || seen.has(page.pathname)) {
        throw new Error('Unexpected or duplicate sitemap URL: ' + loc);
      }
      seen.add(page.pathname);
      const path = page.pathname;
      const article = /^\/answers\/[^/]+\/$/.test(path)
        ? articleFor(readFileSync(join(outDir, path, 'index.html'), 'utf8'))
        : undefined;
      const group = collection(path, article);
      if (!groups.has(group)) groups.set(group, []);
      const day = modifiedDate(article, now);
      const date = day ? '<lastmod>' + day + '</lastmod>' : '';
      groups.get(group).push('<url><loc>' + loc + '</loc>' + date + '</url>');
    }
  }
  const shards = [];
  const counts = {};
  for (const [group, entries] of groups) {
    const name = 'sitemap-' + group + '.xml';
    const content = xml + '<urlset ' + ns + '>\n' + entries.join('\n') + '\n</urlset>\n';
    if (entries.length > 50000 || Buffer.byteLength(content) > 52428800) {
      throw new Error('Sitemap requires splitting: ' + name);
    }
    writeFileSync(join(outDir, name), content);
    shards.push('<sitemap><loc>' + origin + '/' + name + '</loc></sitemap>');
    counts[group] = entries.length;
  }
  writeFileSync(index, xml + '<sitemapindex ' + ns + '>\n' + shards.join('\n') + '\n</sitemapindex>\n');
  return counts;
}
