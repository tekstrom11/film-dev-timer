import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);

test('the offline list has every app file, and nothing that is missing', () => {
  const [, list] = readFileSync(new URL('sw.js', root), 'utf8').match(/FILES = \[([\s\S]*?)\]/);
  const files = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const f of files) assert.ok(existsSync(new URL(f, root)), `${f} is listed but missing`);
  for (const dir of ['js', 'icons']) {
    for (const f of readdirSync(new URL(dir, root))) assert.ok(files.includes(`${dir}/${f}`), `${dir}/${f} isn't listed`);
  }
});
