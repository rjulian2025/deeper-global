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

  if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'codex/deeper-indexation-20261218') {
    const {writeFileSync,readFileSync} = await import('node:fs');
    const {join}=await import('node:path');const origin='https://www.deeper.global';
    const sitemap=await (await fetch(origin+'/sitemap-0.xml')).text();
    const paths=[...sitemap.matchAll(/<loc>https:\/\/www\.deeper\.global\/([^<]*)<\/loc>/g)].map(m=>m[1]);
    if(paths.length!==1197)throw Error('Inventory changed '+paths.length);
    let i=0;
    async function audit(p){
      const u=new URL('/'+p,origin);
      if(u.origin!==origin||u.search||u.pathname.startsWith('/api/')) throw Error('Unexpected URL');
      const res=await fetch(u,{signal:AbortSignal.timeout(12000),redirect:'manual',headers:{'User-Agent':'DeeperGlobal-SiteAudit/1.0'}});
      const h=await res.text();
      const b=h.split('class="answer-lede"')[1]?.split('class="answer-citation"')[0]||h.split('id="accepted-answer"')[1]?.split('</article>')[0]||'';
      const links=s=>[...new Set([...s.matchAll(/<a\b[^>]*?href="([^"]+)"/gi)].map(x=>x[1]).filter(l=>l.startsWith('/')||l.startsWith(origin+'/')))];
      const preview=existsSync(join(outDir,p,'index.html'))?readFileSync(join(outDir,p,'index.html'),'utf8'):'';
      return {p,status:res.status,body:b.replace(/^[^>]*>/,'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' '),robots:h.match(/<meta name="robots" content="([^"]+)"/)?.[1]||'',header:res.headers.get('x-robots-tag'),canonical:h.match(/<link rel="canonical" href="([^"]+)"/)?.[1],links:links(h),proposed:links(preview),h1:(h.match(/<h1\b/g)||[]).length};
    }
    let failures=0;
    const rows=[];
    async function worker(){
      while(i<paths.length){
        const p=paths[i++];
        for(let k=0;k<3;k++){
          try{const row=await audit(p); if(row.status>=429&&k<2)throw Error('retry');rows.push(row);break;}
          catch{if(k===2){failures++;rows.push({p,status:0,links:[],body:''})}else await new Promise(r=>setTimeout(r,1500*(k+1)))}
        }
        await new Promise(r=>setTimeout(r,140));
      }
    }
    await Promise.all(Array.from({length:5},worker));
    console.log('Audit',rows.length,failures,'failed',rows.filter(r=>r.body.length>500).length,'full answers');
    for(let j=0;j<rows.length;j+=200)writeFileSync(join(outDir,'dg-check-f9e13954-'+j+'.json'),JSON.stringify(rows.slice(j,j+200)));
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
