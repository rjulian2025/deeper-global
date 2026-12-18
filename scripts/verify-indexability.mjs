import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const origin = 'https://www.deeper.global';
const locs = s => [...s.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
function attrs(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*["']([^"']*)["']/g)].map(m=>[m[1].toLowerCase(),m[2]]));
}

export function auditOutput(dir) {
  const read = file => readFileSync(join(dir,file),'utf8');
  const problems = [], seen = new Set(), edges = new Map();
  const index = read('sitemap-index.xml');
  if (read('sitemap.xml') !== index) problems.push('sitemap aliases disagree');
  const shards = locs(index);
  if (!shards.length) throw Error('Empty sitemap index');
  for (const file of shards) {
    const shard = new URL(file);
    if (shard.origin !== origin || !/^\/sitemap-[a-z0-9-]+\.xml$/.test(shard.pathname)) throw Error('Invalid shard: '+file);
    for (const url of locs(read(shard.pathname))) {
      const u = new URL(url);
      const path = u.pathname;
      if (u.origin !== origin || u.search || u.hash || !path.endsWith('/') || seen.has(path)) throw Error('Invalid or repeated URL: '+url);
      seen.add(path);
      const page = join(path,'index.html');
      if (!existsSync(join(dir,page))) {problems.push(path+' missing HTML');continue;}
      const html = read(page);
      const tags = [...html.matchAll(/<(?:meta|link)\b[^>]*>/gi)].map(m=>attrs(m[0]));
      const canonicals = tags.filter(a=>a.rel==='canonical');
      if (canonicals.length!==1 || canonicals[0].href!==url) problems.push(path+' canonical mismatch');
      if (tags.some(a=>/^(robots|googlebot)$/i.test(a.name||'') && /\b(noindex|none)\b/i.test(a.content||''))) problems.push(path+' blocked');
      const targets = new Set();
      for (const [tag] of html.matchAll(/<a\b[^>]*>/gi)) {
        const {href,rel}=attrs(tag);
        if (!href || /\bnofollow\b/i.test(rel||'')) continue;
        let link;
        try { link = new URL(href,url); } catch {continue;}
        if (link.origin===origin && link.pathname!==path) targets.add(link.pathname);
      }
      edges.set(path,targets);
    }
  }
  const redirects = new Set(JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8')).redirects.filter(r=>r.permanent && !r.has).map(r=>r.source));
  const inbound = new Map();
  for (const [path,links] of edges) for (const dest of links) {
    if (!/^\/answers\/[^/]+\/$/.test(dest) || dest==='/answers/random/') continue;
    if (!seen.has(dest) && !redirects.has(dest) && !existsSync(join(dir,dest,'index.html'))) problems.push(path+' broken answer link '+dest);
    inbound.set(dest,(inbound.get(dest)||0)+1);
  }
  const answers = [...seen].filter(p=>/^\/answers\/[^/]+\/$/.test(p));
  if (!answers.length) problems.push('no answers');
  const inventory='llms/answers.json';
  if (existsSync(join(dir,inventory))) {
    const feed = new Set(JSON.parse(read(inventory)).answers.map(x=>x.canonical_url));
    if (feed.size !== answers.length || answers.some(p=>!feed.has(origin+p))) problems.push('answer inventory mismatch');
  }
  const weak = answers.filter(p=>!inbound.get(p));
  if (weak.length) console.warn('Answers without a link from another sitemap page',weak.length,weak.slice(0,10));
  if (problems.length) throw Error('Indexability checks failed ('+problems.length+'): '+problems.slice(0,12).join(', '));
  return {urls:seen.size,answers:answers.length,noInbound:weak.length};
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dir=process.env.BUILD_OUT_DIR || 'dist';
  if (process.env.PUBLIC_INDEXABLE!=='false' && process.env.VERCEL_ENV!=='preview' && !dir.includes('preview')) {
    console.log('Indexability',auditOutput(dir));
  }
}
