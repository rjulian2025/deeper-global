import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as mod from 'node:module';
import { setImmediate as tick } from 'node:timers/promises';

const src = readFileSync(new URL('../src/pages/answers/index.astro',import.meta.url),'utf8')
  .split('<script>')[1].split('</script>')[0];
const js = mod.stripTypeScriptTypes ? mod.stripTypeScriptTypes(src) :
  (await import('typescript')).default.transpile(src,{target: 9});

function harness() {
  const events = [], handlers = {};
  let finish;
  const on = (type, fn) => { handlers[type] = fn; };
  const input = { value:'', form:{addEventListener:on}, addEventListener:on };
  const results = { innerHTML:'library', addEventListener:on };
  const status = { hidden:true }, pagination = { hidden:false };
  const nodes = {'#answer-search-input':input, '#answer-results':results,
    '#answer-search-status':status, '#answer-pagination':pagination};
  const window = {location:{search:''}, deeperTrackEvent:(...args)=>events.push(args)};
  const fetch = () => new Promise(resolve => { finish = (ok=true) => resolve({ok,
    json:async()=>[{title:'ADHD burnout',summary:'Test',category:'Focus',url:'/answers/test/',
      updated:'2026', searchableText:'adhd burnout'}]}); });
  runInNewContext(js,{window,document:{querySelector:key=>nodes[key]},fetch,URLSearchParams});
  const edit = value => { input.value=value; handlers.input(); };
  const search = value => { edit(value); handlers.submit({preventDefault(){}}); };
  return {edit,search,events,input,status,results,pagination,complete:ok=>finish(ok)};
}

test('clear while fetching preserves the library and sends no search event',async()=>{
  const x=harness();
  x.search('adhd'); x.edit(''); x.complete(); await tick();
  assert.equal(x.input.value,'');
  assert.equal(x.results.innerHTML,'library');
  assert.equal(x.status.hidden,true);
  assert.equal(x.pagination.hidden,false);
  assert.equal(x.events.length,0);
});
test('a new draft survives a slow response and stale network failures',async()=>{
  for (const ok of [true,false]) {
    const x=harness();
    x.search('adhd'); x.edit('sleep'); x.complete(ok); await tick();
    assert.equal(x.input.value,'sleep');
    assert.equal(x.status.hidden,true);
    assert.equal(x.events.length,0);
  }
});
test('only latest submit renders and records one count without query text',async()=>{
  const x=harness();
  x.search('other'); x.search('burnout'); x.complete(); await tick();
  assert.match(x.results.innerHTML,/ADHD burnout/);
  assert.equal(x.events.length,1);
  assert.equal(x.events[0][1].search_result_count,1);
  assert.doesNotMatch(JSON.stringify(x.events),/burnout/);
  x.edit(''); assert.equal(x.results.innerHTML,'library');
});
test('current error keeps library and allows retry',async()=>{
  const x=harness();
  x.search('adhd'); x.complete(false); await tick();
  assert.equal(x.results.innerHTML,'library');
  assert.match(x.status.textContent,/unavailable/);
  x.search('adhd'); x.complete(); await tick();
  assert.match(x.results.innerHTML,/ADHD burnout/);
});
