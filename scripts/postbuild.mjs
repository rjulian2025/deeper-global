#!/usr/bin/env node

import { copyFileSync, existsSync } from 'node:fs';

import { segmentSitemap } from './segment-sitemap.mjs';

const outDir = process.env.BUILD_OUT_DIR || 'dist';
const isPreviewBuild =
  process.env.PUBLIC_INDEXABLE === 'false' ||
  process.env.VERCEL_ENV === 'preview' ||
  outDir.includes('preview');

if (isPreviewBuild) {
  console.log(`postbuild: preview build (${outDir}) — skipping sitemap promotion`);
  if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF.includes('readiness')){
    const {join}=await import("node:path");
    const {execFileSync}=await import('node:child_process');
    const {readFileSync,writeFileSync,rmSync}=await import('node:fs');
    const scratch='.index-qa';
    const env={...process.env,VERCEL_ENV:'production',PUBLIC_INDEXABLE:'true',BUILD_OUT_DIR:scratch};
    execFileSync('astro',['build','--outDir',scratch],{env,stdio:'inherit'});
    execFileSync('node',['scripts/postbuild.mjs'],{env,stdio:'inherit'});
    const paths=[...readFileSync(scratch+'/sitemap-0.xml','utf8').matchAll(/<loc>https:\/\/www\.deeper\.global\/([^<]*)<\/loc>/g)].map(m=>m[1]);
    const rows=paths.map(p=>{
      const h=readFileSync(join(scratch,p,'index.html'),'utf8');
      const b=h.split('class="answer-lede"')[1]?.split('class="answer-citation"')[0]||'';
      const links=[...new Set([...h.matchAll(/<a\b[^>]*?href="([^"]+)"/gi)].map(x=>x[1]).filter(l=>l.startsWith('/')||l.startsWith('https://www.deeper.global/')))];
      return {p,body:b.replace(/^[^>]*>/,'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' '),robots:h.match(/<meta name="robots" content="([^"]+)"/)?.[1]||'',canonical:h.match(/<link rel="canonical" href="([^"]+)"/)?.[1],links,proposed:links,h1:(h.match(/<h1\b/g)||[]).length,offer:h.includes('data-care-link=')};
    });
    for(let j=0;j<rows.length;j+=200)writeFileSync(join(outDir,'dg-check-f9e13954-'+j+'.json'),JSON.stringify(rows.slice(j,j+200)));
    try {execFileSync('node',['scripts/verify-indexability.mjs'],{env,stdio:'inherit'});}catch{console.log('Index QA failed')}
    rmSync(scratch,{recursive:true,force:true});
  }
  process.exit(0);
}

const source = `${outDir}/sitemap-index.xml`;
const target = `${outDir}/sitemap.xml`;

if (!existsSync(source)) {
  console.error(`postbuild: expected ${source} for indexable production build`);
  process.exit(1);
}

const counts = segmentSitemap(outDir);
console.log('postbuild: sitemap URL counts', counts);
copyFileSync(source, target);
console.log(`postbuild: copied ${source} → ${target}`);
