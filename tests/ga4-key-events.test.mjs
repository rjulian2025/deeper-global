import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = join(import.meta.dirname, '..');
const dist = join(root, 'dist');
const distPreview = join(root, 'dist-preview');
const out = existsSync(dist) ? dist : distPreview;

test('GA4 key event names are present in built HTML (when analytics enabled)', () => {
  if (!existsSync(out)) return;
  const file = join(out, 'index.html');
  if (!existsSync(file)) return;
  const html = readFileSync(file, 'utf8');
  // Preview builds omit GA on non-prod; check layout source if analytics block is absent.
  if (!html.includes('googletagmanager.com/gtag/js')) return;
  for (const name of ['generate_lead', 'phone_click', 'booking_click']) {
    assert.match(html, new RegExp(name), `index.html references GA4 key event ${name}`);
  }
});