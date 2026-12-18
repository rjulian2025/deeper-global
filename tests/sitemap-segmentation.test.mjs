import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { segmentSitemap } from '../scripts/segment-sitemap.mjs';

const origin = 'https://www.deeper.global';
const postbuild = fileURLToPath(new URL('../scripts/postbuild.mjs', import.meta.url));
const read = (dir, file) => readFileSync(join(dir, file), 'utf8');
const dates = { datePublished: '2024-01-01', dateModified: '2025-06-19T13:15:00Z' };

function fixture(t, pages) {
  const dir = mkdtempSync(join(tmpdir(), 'deeper-site-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'sitemap-index.xml'), '<sitemapindex><sitemap><loc>' + origin + '/sitemap-0.xml</loc></sitemap></sitemapindex>');
  const entries = pages.map(([path, data]) => {
    if (data) {
      mkdirSync(join(dir, path), { recursive: true });
      const graph = { '@graph': [{ '@type': 'Article', ...data }] };
      writeFileSync(join(dir, path, 'index.html'), '<script type="application/ld+json">' + JSON.stringify(graph) + '</script>');
    }
    return '<url><loc>' + origin + path + '</loc></url>';
  });
  writeFileSync(join(dir, 'sitemap-0.xml'), '<urlset>' + entries.join('') + '</urlset>');
  return dir;
}

test('production index covers each source URL exactly once and respects reviewer attribution', t => {
  const pages = [
    ['/'], ['/answers/'], ['/answers/page/2/'], ['/reviewers/one/'], ['/topics/care/'], ['/modalities/cbt/'],
    ['/answers/one/', { ...dates, reviewedBy: { '@id': '#expert' } }],
    ['/answers/two/', { ...dates, contributor: { '@id': '#expert' } }],
    ['/answers/how-do-i-manage-adhd-burnout/', dates],
  ];
  const dir = fixture(t, pages);
  const original = read(dir, 'sitemap-0.xml');
  execFileSync(process.execPath, [postbuild], {
    env: { ...process.env, BUILD_OUT_DIR: dir, PUBLIC_INDEXABLE: 'true', VERCEL_ENV: 'production' },
  });
  const index = read(dir, 'sitemap-index.xml');
  assert.equal(index, read(dir, 'sitemap.xml'));
  assert.equal(read(dir, 'sitemap-0.xml'), original);
  assert.doesNotMatch(index, /sitemap-0.xml/);
  const files = Array.from(index.matchAll(/<loc>(.*?)<\/loc>/g), m => new URL(m[1]).pathname);
  assert.equal(files.length, 8);
  const urls = files.flatMap(file => Array.from(read(dir, file).matchAll(/<loc>(.*?)<\/loc>/g), m => m[1]));
  assert.deepEqual(urls.sort(), pages.map(([path]) => origin + path).sort());
  assert.match(read(dir, 'sitemap-answers-reviewed.xml'), /answers\/one\//);
  assert.match(read(dir, 'sitemap-answers-general.xml'), /answers\/two\//);
  assert.match(read(dir, 'sitemap-answers-priority.xml'), /<lastmod>2025-06-19<\/lastmod>/);
  assert.doesNotMatch(read(dir, 'sitemap-site.xml'), /lastmod/);
});

test('omit missing, invalid, future and pre-publication modification dates', t => {
  const datesToSkip = [undefined, 'nonsense', '2025-02-30', '2030-01-01', '2023-12-31'];
  const dir = fixture(t, datesToSkip.map((dateModified, i) => ['/answers/' + i + '/', { ...dates, dateModified }]));
  segmentSitemap(dir, Date.parse('2026-01-01'));
  assert.doesNotMatch(read(dir, 'sitemap-answers-general.xml'), /lastmod/);
});

test('duplicate URLs fail the build', t => {
  const dir = fixture(t, [['/'], ['/']]);
  assert.throws(() => segmentSitemap(dir), /duplicate/);
});

test('preview does not write any sitemap', t => {
  const dir = fixture(t, [['/']]);
  rmSync(join(dir, 'sitemap-index.xml'));
  rmSync(join(dir, 'sitemap-0.xml'));
  execFileSync(process.execPath, [postbuild], {
    env: { ...process.env, BUILD_OUT_DIR: dir, VERCEL_ENV: 'preview' },
  });
  for (const file of ['sitemap-index.xml', 'sitemap.xml', 'sitemap-site.xml']) assert.equal(existsSync(join(dir, file)), false);
});
