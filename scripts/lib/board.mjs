// Reads the task board as the Barkpark GitHub bridge mirrors it: every task under
// the Studio Parity goal is a sub-issue of FRIKKern/barkpark#21665 (public repo,
// so no Barkpark token is needed in CI). See docs/decisions/0003.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

export const GOAL = { repo: 'FRIKKern/barkpark', issue: 21665, task: 'task-130be6b834d485ae' };

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try { return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim(); } catch { return ''; }
}

export async function gh(path) {
  const t = token();
  const res = await fetch(`https://api.github.com/${path}`, {
    headers: { accept: 'application/vnd.github+json', ...(t && { authorization: `Bearer ${t}` }) },
  });
  if (!res.ok) throw new Error(`GitHub ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

async function subIssues(issue) {
  const rows = [];
  for (let page = 1; ; page++) {
    const batch = await gh(`repos/${GOAL.repo}/issues/${issue}/sub_issues?per_page=100&page=${page}`);
    rows.push(...batch);
    if (batch.length < 100) break;
  }
  // Sub-goals (e.g. the Freeform track) carry their own children: walk them too.
  for (const i of [...rows]) if (i.sub_issues_summary?.total) rows.push(...(await subIssues(i.number)));
  return rows;
}

// One row per task: { id: 'J21' | 'D03' | 'P0' | 'gap' | 'other', title, status, closedAt, url }.
// status: done | cancelled | in_progress | open — from the bridge's status:* label — or
// built: open, labelled awaiting-owner-signoff (a builder built and self-reviewed it; the
// quality owner's side-by-side sign-off is pending). Only an owner sign-off makes it done.
export async function tasks() {
  return (await subIssues(GOAL.issue)).map((i) => {
    const label = i.labels.map((l) => l.name).find((n) => n.startsWith('status:'));
    let status = label ? label.slice(7) : 'open';
    if (status === 'cancelled' || (i.state === 'closed' && i.state_reason === 'not_planned')) status = 'cancelled';
    else if (i.state === 'closed') status = 'done';
    else if (i.labels.some((l) => l.name === 'awaiting-owner-signoff')) status = 'built';
    const j = i.title.match(/^([JDB]\d\d)\b/);
    const id = j ? j[1] : i.title.startsWith('P0 ') ? 'P0' : i.title.startsWith('Barkpark:') ? 'gap' : 'other';
    return { id, title: i.title, status, closedAt: i.closed_at, url: i.html_url };
  });
}

const TRACKS = [
  { name: 'Sanity', heading: '# Journeys', prefix: 'J', column: 'Phase' },
  { name: 'Freeform', heading: '## Freeform track (PortableDoc documents)', prefix: 'D', column: 'Mode' },
  { name: 'Barkpark-native', heading: '## Barkpark-native track', prefix: 'B', column: 'Phase' },
];
const ISSUE_LINK = new RegExp(`^\\[#([1-9]\\d*)\\]\\((https://github\\.com/${GOAL.repo}/issues/\\1)\\)$`, 'i');

function tableCells(line) {
  const cells = [];
  let start = 0;
  // Advance past escaped characters before looking for the next separator.
  for (const match of line.matchAll(/\\.|(\|)/g)) {
    if (!match[1]) continue;
    cells.push(line.slice(start, match.index).trim());
    start = match.index + 1;
  }
  cells.push(line.slice(start).trim());
  if (cells[0] === '') cells.shift();
  if (cells.at(-1) === '') cells.pop();
  return cells.map((cell) => cell.replace(/\\([\\|])/g, '$1'));
}

function journeyTable(lines, { name, heading, prefix, column }, seenIssues) {
  const table = `${name} journey table`;
  const start = lines.indexOf(heading);
  const nextHeading = lines.findIndex((line, index) => index > start && TRACKS.some((track) => track.heading === line));
  const end = nextHeading === -1 ? lines.length : nextHeading;
  const header = lines.findIndex((line, index) => index > start && index < end && tableCells(line)[0] === 'ID');
  if (start === -1 || header === -1) throw new Error(`JOURNEYS.md: missing ${table}`);

  function rowError(index, problem) {
    return new Error(`JOURNEYS.md: ${table} line ${index + 1}: ${problem}: ${lines[index] ?? '(missing)'}`);
  }

  const columns = ['ID', column, 'Journey', 'Feel rows that matter most', 'Board tasks'];
  const headers = tableCells(lines[header]);
  if (headers.length !== columns.length || !columns.every((label, i) => headers[i] === label)) {
    throw rowError(header, 'unexpected columns');
  }
  const alignment = tableCells(lines[header + 1] ?? '');
  if (alignment.length !== columns.length || !alignment.every((cell) => /^:?-+:?$/.test(cell))) {
    throw rowError(header + 1, 'invalid table separator');
  }

  const idFormat = new RegExp(`^${prefix}\\d{2}$`);
  // The crown star is an annotation on the phase, which the renderer uses as a key.
  const groupFormat = column === 'Phase' ? /^(\d+|after)(?:\s*★)?$/ : /^(main|alternative|both)$/;
  const rows = new Map();
  let ended = false;
  for (let i = header + 2; i < end; i++) {
    const line = lines[i];
    if (line === '') {
      ended = true;
      continue;
    }
    const cells = tableCells(line);
    if (ended) {
      if (line.startsWith('|') || cells.length > 1) throw rowError(i, 'unexpected row after the table');
      continue;
    }
    const [id, groupCell, description, feel, links] = cells;
    const group = groupFormat.exec(groupCell)?.[1];
    if (cells.length !== columns.length || !idFormat.test(id) || !group || !description || !feel) {
      throw rowError(i, 'invalid journey row');
    }
    if (rows.has(id)) throw rowError(i, `duplicate journey ID ${id}`);

    const issueUrls = [];
    if (links && links !== '—') {
      for (const link of links.split(',')) {
        const url = ISSUE_LINK.exec(link.trim())?.[2].toLowerCase();
        if (!url) throw rowError(i, 'invalid board issue link');
        if (seenIssues.has(url)) throw rowError(i, `board issue already linked for ${seenIssues.get(url)}`);
        seenIssues.set(url, id);
        issueUrls.push(url);
      }
    }
    rows.set(id, { id, group, description, issueUrls });
  }
  if (rows.size === 0) throw new Error(`JOURNEYS.md: ${table} has no rows`);
  return [...rows.values()];
}

export function roadmapJourneys(file = new URL('../../JOURNEYS.md', import.meta.url)) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((line) => line.trim());
  const seenIssues = new Map();
  return TRACKS.flatMap((track) => journeyTable(lines, track, seenIssues));
}

// Phases from the table in docs/ROADMAP.md (its one home).
export function phases(file = new URL('../../docs/ROADMAP.md', import.meta.url)) {
  const out = [];
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/^\| (\d|after) \| ([^|]+)\| ([^|]+)\|/gm)) {
    out.push({ key: m[1], name: m[2].trim(), gives: m[3].trim() });
  }
  return out;
}

// Rewrite the block between <!-- name:start --> and <!-- name:end --> in a file.
export function replaceBlock(file, name, body) {
  const src = fs.readFileSync(file, 'utf8');
  const re = new RegExp(`(<!-- ${name}:start -->\\n)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!re.test(src)) throw new Error(`${file}: missing <!-- ${name}:start/end --> markers`);
  // A replacer function, so `$1`, `$&` or `$$` in the body land as written.
  const next = src.replace(re, (_, start, end) => `${start}${body}${end}`);
  if (next !== src) fs.writeFileSync(file, next);
  return next !== src;
}
