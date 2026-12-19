import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { roadmapJourneys } from './lib/board.mjs';

const check = fileURLToPath(new URL('./check-roadmap-board.mjs', import.meta.url));
const roadmapUrl = new URL('../JOURNEYS.md', import.meta.url).href;
const issueUrl = (number) => `https://github.com/FRIKKern/barkpark/issues/${number}`;
const link = (number) => `[#${number}](${issueUrl(number)})`;
const ids = ['J19', 'J54', 'D01', 'B01'];

const tracks = [
  {
    name: 'Sanity',
    heading: '# Journeys',
    header: '| ID | Phase | Journey | Feel rows that matter most | Board tasks |',
    rows: [
      `| J19 | 1 | Keyboard only | F5 | ${link(21678)} |`,
      `| J54 | 2 | File field | F9 | ${link(40001)} |`,
    ],
  },
  {
    name: 'Freeform',
    heading: '## Freeform track (PortableDoc documents)',
    header: '| ID | Mode | Journey | Feel rows that matter most | Board tasks |',
    rows: [`| D01 | main | Open in the canvas | F3 | ${link(21764)} |`],
  },
  {
    name: 'Barkpark-native',
    heading: '## Barkpark-native track',
    header: '| ID | Phase | Journey | Feel rows that matter most | Board tasks |',
    rows: [`| B01 | 1 | Norwegian Studio UI | F10 | ${link(21849)} |`],
  },
];
const separator = '|---|---|---|---|---|';
const roadmap = tracks.map(({ heading, header, rows }) =>
  [heading, '', header, separator, ...rows].join('\n')).join('\n\n');

function issue(number, title, fields) {
  return { number, title, html_url: issueUrl(number), labels: [], state: 'open', ...fields };
}

const j19 = issue(21678, 'J19: Keyboard only');
const followUp = issue(21882, 'J19 flake: Ctrl+K sometimes does not open global search');
const otherJourneys = [
  issue(40001, 'J54: File field'),
  issue(21764, 'D01: Open in the canvas'),
  issue(21849, 'B01: Norwegian Studio UI'),
];
const board = [j19, ...otherJourneys];

function run(issues, markdown = roadmap) {
  // Exercise the real CLI and board reader with a roadmap and paginated GitHub fixture.
  const mock = `
    import fs from 'node:fs';
    const readFileSync = fs.readFileSync;
    fs.readFileSync = (file, ...args) => file instanceof URL && file.href === ${JSON.stringify(roadmapUrl)}
      ? ${JSON.stringify(markdown)} : readFileSync(file, ...args);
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

function expectCounts(result, withOne, mismatches = []) {
  assert.equal(result.stdout.trim(), `journeys in the roadmap: ${ids.length}; with one board task: ${withOne}`);
  assert.equal(result.status, mismatches.length ? 1 : 0, result.stderr);
  assert.equal(result.stderr.trim(), mismatches.join('\n'));
}

const missing = (id) => `${id}: missing (0 board tasks)`;

test('a follow-up with a journey ID in its title cannot satisfy the check', () => {
  expectCounts(run([followUp, ...otherJourneys]), 3, [missing('J19')]);
});

test('a linked completed task counts after a title edit, even with a follow-up on the board', () => {
  const completed = { ...j19, title: 'Keyboard journey', state: 'closed', state_reason: 'completed' };
  expectCounts(run([completed, followUp, ...otherJourneys]), 4);
});

test('cancelled linked tasks do not count', () => {
  const notPlanned = { ...j19, state: 'closed', state_reason: 'not_planned' };
  const labelled = { ...j19, labels: [{ name: 'status:cancelled' }, { name: 'awaiting-owner-signoff' }] };
  for (const cancelled of [notPlanned, labelled]) {
    expectCounts(run([cancelled, ...otherJourneys]), 3, [missing('J19')]);
  }
});

test('the check exits 1 and counts every linked duplicate on the board', () => {
  const markdown = roadmap.replace(link(21764), [21764, 40002, 40003].map(link).join(', '));
  expectCounts(run([...board, issue(40002, 'Second canvas task'), issue(40003, 'Third canvas task')], markdown),
    3, ['D01: duplicate (3 board tasks)']);
});

test('the check exits 1 when the board is empty', () => {
  expectCounts(run([]), 0, ids.map(missing));
});

test('the check reads the second board page', () => {
  const unrelated = Array.from({ length: 100 }, (_, i) => issue(i + 1, 'Other task'));
  expectCounts(run([...unrelated, ...board]), 4);
});

test('all journey tables accept padded rows and alignment markers and preserve escaped pipes', () => {
  const markdown = roadmap
    .replaceAll(separator, '  | :--- | ---: | :---: | --- | --- |  ')
    .replace('J54 | 2 | File field', ' J54|  2  | File \\| field')
    .replace('| D01 | main | Open in the canvas', '   |  D01 |main| Open \\| in the canvas')
    .replace(tracks[2].rows[0], `  B01| 1| Norwegian Studio \\| UI | F10 | ${link(21849)}   `);
  expectCounts(run(board, markdown), 4);
});

test('the checked-in roadmap accounts for every journey and preserves crown phases', () => {
  const markdown = readFileSync(new URL(roadmapUrl), 'utf8');
  const rows = [...markdown.matchAll(/^\s*\|?\s*([JDB]\d{2})\s*\|([^|\r\n]+)/gm)]
    .map(([, id, group]) => [id, group.replace('★', '').trim()]);
  assert.deepEqual(roadmapJourneys().map(({ id, group }) => [id, group]), rows);
});

for (const { name, header, rows } of tracks) {
  test(`the check names the ${name} table if a row is malformed`, () => {
    const row = rows.at(-1);
    const malformed = row.replace(/\| F\d+ /, '');
    const result = run(board, roadmap.replace(row, malformed));
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(`${name} journey table.*${row.split('|')[1].trim()}`));
  });

  test(`the check names the ${name} table if it is missing or contains no rows`, () => {
    const table = [header, separator, ...rows].join('\n');
    const absent = run(board, roadmap.replace(table, ''));
    assert.equal(absent.status, 1);
    assert.match(absent.stderr, new RegExp(`missing ${name} journey table`));
    const empty = run(board, roadmap.replace(table, [header, separator].join('\n')));
    assert.equal(empty.status, 1);
    assert.match(empty.stderr, new RegExp(`${name} journey table has no rows`));
  });
}
