// Uses the same journey lists as generate-roadmap.mjs and counts every board row.
import { freeformJourneys, journeyPhases, nativeJourneys, tasks } from './lib/board.mjs';

const ids = [...Object.keys(journeyPhases()), ...freeformJourneys(), ...nativeJourneys()];
if (ids.length === 0) throw new Error('No roadmap journeys found in JOURNEYS.md');

const counts = new Map(ids.map((id) => [id, 0]));
for (const { id } of await tasks()) {
  if (counts.has(id)) counts.set(id, counts.get(id) + 1);
}

const mismatches = [...counts].filter(([, count]) => count !== 1);
console.log(`journeys in the roadmap: ${counts.size}; with one board task: ${counts.size - mismatches.length}`);
for (const [id, count] of mismatches) {
  console.error(`${id}: ${count === 0 ? 'missing' : 'duplicate'} (${count} board tasks)`);
}
if (mismatches.length) process.exitCode = 1;
