import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const check = fileURLToPath(new URL('./check-roadmap-board.mjs', import.meta.url));
const roadmap = readFileSync(new URL('../JOURNEYS.md', import.meta.url), 'utf8');
const ids = [...roadmap.matchAll(/^\| ([JDB]\d{2}) \|/gm)].map(([, id]) => id);
const track = (prefix) => ids.find((id) => id.startsWith(prefix));

function run(titles) {
  const issues = titles.map((title) => ({ title, labels: [], state: 'open' }));
  // Exercise the real CLI and board reader with a paginated, in-memory GitHub response.
  const mock = `
    globalThis.fetch = async (url) => {
      const { searchParams } = new URL(url);
      const size = Number(searchParams.get('per_page'));
      const start = (Number(searchParams.get('page')) - 1) * size;
      return Response.json(${JSON.stringify(issues)}.slice(start, start + size));
    };
  `;
  const result = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(mock)}`, check], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_TOKEN: 'fixture' },
    timeout: 4000,
  });
  assert.ifError(result.error);
  return result;
}

function summary(withOne) {
  return `journeys in the roadmap: ${ids.length}; with one board task: ${withOne}`;
}

test('the check exits 1 and lists journeys with zero board tasks', () => {
  const missing = ['J', 'D', 'B'].map(track);
  const result = run(ids.filter((id) => !missing.includes(id)));
  assert.equal(result.status, 1);
  assert.equal(result.stdout.trim(), summary(ids.length - missing.length));
  assert.equal(result.stderr.trim(), missing.map((id) => `${id}: missing (0 board tasks)`).join('\n'));
});

test('the check exits 1 and counts every duplicate board task', () => {
  const id = track('D');
  const result = run([...ids, `${id}: Second task`, `${id}: Third task`]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout.trim(), summary(ids.length - 1));
  assert.equal(result.stderr.trim(), `${id}: duplicate (3 board tasks)`);
});

test('the check exits 0 when each roadmap journey has exactly one board task', () => {
  const result = run([...ids, 'P0 Foundation', 'Barkpark: Server gap', 'Other task']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), summary(ids.length));
  assert.equal(result.stderr, '');
});
